import { db } from "../../../../utils/prisma";
import { requireBarberOrAbove } from "../../../../utils/adminSession";
import { writeAccessLog } from "../../../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const staff = await requireBarberOrAbove(event);
  const id = getRouterParam(event, "id");
  if (!id || id.length > 191) throw createError({ statusCode: 400, statusMessage: "Pagamento inválido" });

  const payment = await db.orm.public.PaymentTransaction.whereUnique({ id })
    .select("id")
    .include("appointment", (rel) => rel.select("barberId"))
    .first();
  if (!payment) throw createError({ statusCode: 404, statusMessage: "Pagamento não encontrado" });
  if (staff.role === "BARBER" && payment.appointment?.barberId !== staff.barberId) {
    throw createError({ statusCode: 403, statusMessage: "Pagamento não pertence a este barbeiro." });
  }
  const canceled = await db.orm.public.PaymentTransaction.where({ id, status: "PENDENTE" }).updateAndCount({ status: "CANCELADO" });
  if (canceled !== 1) throw createError({ statusCode: 409, statusMessage: "Este pagamento já foi atualizado" });
  await writeAccessLog(event, true, "payment_cancel", undefined);
  return { id, status: "CANCELADO" as const };
});
