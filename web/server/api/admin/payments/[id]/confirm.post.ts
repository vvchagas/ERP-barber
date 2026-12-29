import { and } from "@prisma/orm-postgres/orm-client";
import { db } from "../../../../utils/prisma";
import { requireBarberOrAbove } from "../../../../utils/adminSession";
import { settlePayment } from "../../../../utils/paymentSettlement";
import { writeAccessLog } from "../../../../utils/accessLog";

// Equipe confirma um pagamento PENDENTE (PIX no balcão ou pedido do cliente):
// só aqui o atendimento conclui, a comissão nasce e a assinatura ativa.
export default defineEventHandler(async (event) => {
  const staff = await requireBarberOrAbove(event);
  const id = getRouterParam(event, "id");
  if (!id || id.length > 191) throw createError({ statusCode: 400, statusMessage: "Pagamento inválido" });

  const confirmed = await db.transaction(async (tx) => {
    const payment = await tx.orm.public.PaymentTransaction.whereUnique({ id })
      .select("id", "appointmentId", "planId", "customerId", "method", "grossAmount", "status")
      .include("appointment", (rel) => rel.select("barberId", "status"))
      .first();
    if (!payment) throw createError({ statusCode: 404, statusMessage: "Pagamento não encontrado" });
    if (staff.role === "BARBER" && payment.appointment?.barberId !== staff.barberId) {
      throw createError({ statusCode: 403, statusMessage: "Pagamento não pertence a este barbeiro." });
    }
    // Mesma chave do checkout: confirmação e nova cobrança não correm juntas.
    const lockKey = payment.appointmentId ? `payment:appointment:${payment.appointmentId}` : `payment:customer:${payment.customerId}`;
    await tx.query(tx.raw.sql`SELECT 1 AS locked WHERE pg_advisory_xact_lock(hashtext(${lockKey})) IS NULL`
      .returnsRow({ locked: "pg/int4@1" })
      .build());
    if (payment.appointment && (payment.appointment.status === "FALTOU" || payment.appointment.status === "CANCELADO")) {
      throw createError({ statusCode: 409, statusMessage: "Status do agendamento não permite pagamento" });
    }
    if (payment.appointmentId) {
      const alreadyPaid = await tx.orm.public.PaymentTransaction
        .where((row) => and(row.appointmentId.eq(payment.appointmentId ?? ""), row.status.eq("CONFIRMADO")))
        .select("id")
        .first();
      if (alreadyPaid) throw createError({ statusCode: 409, statusMessage: "Este agendamento já possui pagamento confirmado" });
    }
    const claimed = await tx.orm.public.PaymentTransaction.where({ id, status: "PENDENTE" }).updateAndCount({ status: "CONFIRMADO", paidAt: new Date() });
    if (claimed !== 1) throw createError({ statusCode: 409, statusMessage: "Este pagamento já foi atualizado" });
    await settlePayment(tx, payment);
    return { id, status: "CONFIRMADO" as const };
  });
  await writeAccessLog(event, true, "payment_confirm", undefined);
  return confirmed;
});
