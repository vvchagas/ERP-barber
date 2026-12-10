import { z } from "zod";
import { db } from "../../utils/prisma";
import { consumeRateLimit } from "../../utils/rateLimit";
import { isValidQuickActionSignature } from "../../utils/quickAction";
import { createAdminNotification } from "../../utils/adminNotifications";
import { readJsonBody } from "../../utils/requestValidation";

const bodySchema = z.object({
  id: z.string().min(1).max(191),
  action: z.enum(["confirm", "cancel"]),
  sig: z.string().min(20).max(100),
}).strict();

export default defineEventHandler(async (event) => {
  const limit = await consumeRateLimit(`quick-action:${getRequestIP(event, { xForwardedFor: true }) || "unknown"}`, 20, 15 * 60 * 1000);
  if (!limit.allowed) {
    setResponseHeader(event, "Retry-After", limit.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas. Aguarde." });
  }
  const parsed = await readJsonBody(event, bodySchema);
  if (!isValidQuickActionSignature(event, parsed.id, parsed.action, parsed.sig)) {
    throw createError({ statusCode: 403, statusMessage: "Link inválido ou expirado." });
  }
  const { id, action } = parsed;

  const appointment = await db.orm.public.Appointment.whereUnique({ id }).select("status", "scheduledAt", "customerId").include("customer", (rel) => rel.select("name")).include("barber", (rel) => rel.select("name")).first();
  if (!appointment) throw createError({ statusCode: 404, statusMessage: "Agendamento não encontrado." });
  if (!appointment.customer || !appointment.barber) {
    throw createError({ statusCode: 409, statusMessage: "Os dados de cliente ou barbeiro do agendamento não estão disponíveis." });
  }
  const customerName = appointment.customer.name;
  const barberName = appointment.barber.name;
  if (appointment.status !== "AGENDADO") {
    throw createError({ statusCode: 409, statusMessage: "Este agendamento já foi atualizado." });
  }
  if (appointment.scheduledAt.getTime() <= Date.now()) {
    throw createError({ statusCode: 409, statusMessage: "Este horário já passou." });
  }
  // "confirm" só reconhece a presença: o status AGENDADO já vale como confirmado.
  if (action === "confirm") return { action, scheduledAt: appointment.scheduledAt };

  await db.transaction(async (tx) => {
    const updated = await tx.orm.public.Appointment.where({ id, status: "AGENDADO" }).updateAndCount({ status: "CANCELADO" });
    if (updated !== 1) {
      throw createError({ statusCode: 409, statusMessage: "Este agendamento já foi atualizado." });
    }
    try {
      await createAdminNotification({
        type: "APPOINTMENT_CANCELED",
        title: "Vaga liberada pelo lembrete",
        message: `${customerName} liberou o horário com ${barberName}.`,
        metadata: { appointmentId: id, customerId: appointment.customerId },
      }, tx);
    } catch (notifyErr) {
      console.error("[QUICK_ACTION_NOTIFY_FAIL]", notifyErr instanceof Error ? notifyErr.message : String(notifyErr));
    }
  });
  return { action, scheduledAt: appointment.scheduledAt };
});
