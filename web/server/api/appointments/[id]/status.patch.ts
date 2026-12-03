import { z } from "zod";
import { prisma } from "../../../utils/prisma";
import { requireBarberOrAbove } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";

const paramsSchema = z.object({ id: z.string().min(1).max(191) });
const bodySchema = z.object({
  status: z.enum(["AGENDADO", "EM_ATENDIMENTO", "CONCLUIDO", "FALTOU", "CANCELADO"]),
}).strict();

export default defineEventHandler(async (event) => {
  const staff = await requireBarberOrAbove(event);
  const params = paramsSchema.safeParse(getRouterParams(event));
  const body = bodySchema.safeParse(await readBody(event));
  if (!params.success || !body.success) {
    throw createError({ statusCode: 400, statusMessage: "Dados inválidos" });
  }
  if (staff.role === "BARBER" && (body.data.status !== "CONCLUIDO" || !staff.barberId)) {
    throw createError({ statusCode: 403, statusMessage: "Barbeiros só podem concluir atendimentos próprios" });
  }

  const appointment = await prisma.$transaction(async (tx) => {
    const previous = await tx.appointment.findUnique({
      where: { id: params.data.id },
      select: {
        id: true,
        customerId: true,
        status: true,
        barberId: true,
        services: { select: { unitPrice: true, quantity: true } },
        barber: { select: { name: true, commissionRate: true } },
        customer: { select: { id: true, name: true } },
      },
    });
    if (!previous) throw createError({ statusCode: 404, statusMessage: "Agendamento não encontrado" });
    if (staff.role === "BARBER" && (
      previous.barberId !== staff.barberId
      || (previous.status !== "AGENDADO" && previous.status !== "EM_ATENDIMENTO")
    )) {
      throw createError({ statusCode: 403, statusMessage: "Atendimento não pertence a este barbeiro" });
    }

    const updated = await tx.appointment.update({
      where: { id: previous.id },
      data: { status: body.data.status },
      select: { id: true, status: true },
    });
    if (previous.status !== body.data.status && body.data.status === "CANCELADO") {
      await createAdminNotification({
        type: "APPOINTMENT_CANCELED",
        title: "Agendamento cancelado",
        message: `O agendamento de ${previous.customer.name} com ${previous.barber.name} foi cancelado.`,
        metadata: { appointmentId: previous.id, customerId: previous.customerId },
      }, tx);
    }
    if (previous.status !== body.data.status && body.data.status === "CONCLUIDO") {
      const grossCents = previous.services.reduce(
        (sum, service) => sum + Math.round(Number(service.unitPrice) * 100) * service.quantity,
        0,
      );
      const existingCommission = await tx.commissionRecord.findUnique({
        where: { appointmentId_barberId: { appointmentId: previous.id, barberId: previous.barberId } },
      });
      if (!existingCommission) {
        const rate = Number(previous.barber.commissionRate);
        await tx.commissionRecord.create({
          data: {
            appointmentId: previous.id,
            barberId: previous.barberId,
            grossAmount: grossCents / 100,
            commissionRate: rate,
            commissionAmount: Math.round(grossCents * rate) / 100,
          },
        });
      }
      await createAdminNotification({
        type: "APPOINTMENT_COMPLETED",
        title: "Atendimento concluído",
        message: `O atendimento de ${previous.customer.name} foi concluído.`,
        metadata: { appointmentId: previous.id, customerId: previous.customerId },
      }, tx);
    }
    return updated;
  });
  await writeAccessLog(event, true, `appointment_status_${body.data.status}`, staff.email ?? undefined);
  return appointment;
});
