import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireBarberOrAbove } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { readJsonBody } from "../../../utils/requestValidation";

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

  const appointment = await db.transaction(async (tx) => {
    const previous = await tx.orm.public.Appointment.whereUnique({ id: params.data.id }).select("id", "customerId", "status", "barberId").include("services", (rel) => rel.select("unitPrice", "quantity")).include("barber", (rel) => rel.select("name", "commissionRate")).include("customer", (rel) => rel.select("id", "name")).first();
    if (!previous) throw createError({ statusCode: 404, statusMessage: "Agendamento não encontrado" });
    if (!previous.customer || !previous.barber) {
      throw createError({ statusCode: 409, statusMessage: "Os dados de cliente ou barbeiro do agendamento não estão disponíveis" });
    }
    if (staff.role === "BARBER" && (
      previous.barberId !== staff.barberId
      || (previous.status !== "AGENDADO" && previous.status !== "EM_ATENDIMENTO")
    )) {
      throw createError({ statusCode: 403, statusMessage: "Atendimento não pertence a este barbeiro" });
    }

    const updated = await tx.orm.public.Appointment.whereUnique({ id: previous.id }).select("id", "status").update({ status: body.data.status });
    if (!updated) throw createError({ statusCode: 404, statusMessage: "Agendamento não encontrado" });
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
      const existingCommission = await tx.orm.public.CommissionRecord.where({ appointmentId: previous.id, barberId: previous.barberId }).first();
      if (!existingCommission) {
        const rate = Number(previous.barber.commissionRate);
        await tx.orm.public.CommissionRecord.create({
            appointmentId: previous.id,
            barberId: previous.barberId,
            grossAmount: String(grossCents / 100),
            commissionRate: String(rate),
            commissionAmount: String(Math.round(grossCents * rate) / 100),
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
