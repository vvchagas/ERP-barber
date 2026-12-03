import { z } from "zod";
import { prisma } from "../../utils/prisma";
import { consumeRateLimit } from "../../utils/rateLimit";
import { isValidQuickActionSignature } from "../../utils/quickAction";
import { createAdminNotification } from "../../utils/adminNotifications";

const bodySchema = z.object({
  id: z.string().min(1).max(191),
  action: z.enum(["confirm", "cancel"]),
  sig: z.string().min(20).max(100),
}).strict();

export default defineEventHandler(async (event) => {
  const limit = await consumeRateLimit(`quick-action:${getRequestIP(event) || "unknown"}`, 20, 15 * 60 * 1000);
  if (!limit.allowed) {
    setResponseHeader(event, "Retry-After", limit.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas. Aguarde." });
  }
  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success || !isValidQuickActionSignature(event, parsed.data.id, parsed.data.action, parsed.data.sig)) {
    throw createError({ statusCode: 403, statusMessage: "Link inválido ou expirado." });
  }
  const { id, action } = parsed.data;

  const appointment = await prisma.appointment.findUnique({
    where: { id },
    select: { status: true, scheduledAt: true, customerId: true, customer: { select: { name: true } }, barber: { select: { name: true } } },
  });
  if (!appointment) throw createError({ statusCode: 404, statusMessage: "Agendamento não encontrado." });
  if (appointment.status !== "AGENDADO") {
    throw createError({ statusCode: 409, statusMessage: "Este agendamento já foi atualizado." });
  }
  if (appointment.scheduledAt.getTime() <= Date.now()) {
    throw createError({ statusCode: 409, statusMessage: "Este horário já passou." });
  }
  // "confirm" só reconhece a presença: o status AGENDADO já vale como confirmado.
  if (action === "confirm") return { action, scheduledAt: appointment.scheduledAt };

  await prisma.$transaction(async (tx) => {
    const updated = await tx.appointment.updateMany({ where: { id, status: "AGENDADO" }, data: { status: "CANCELADO" } });
    if (updated.count !== 1) {
      throw createError({ statusCode: 409, statusMessage: "Este agendamento já foi atualizado." });
    }
    await createAdminNotification({
      type: "APPOINTMENT_CANCELED",
      title: "Vaga liberada pelo lembrete",
      message: `${appointment.customer.name} liberou o horário com ${appointment.barber.name}.`,
      metadata: { appointmentId: id, customerId: appointment.customerId },
    }, tx);
  });
  return { action, scheduledAt: appointment.scheduledAt };
});
