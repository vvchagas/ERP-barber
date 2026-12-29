import { and } from "@prisma/orm-postgres/orm-client";
import { db } from "../../../utils/prisma";
import { requireBarberOrAbove } from "../../../utils/adminSession";
import { PENDING_TTL_MS } from "../../../utils/paymentMath";

export default defineEventHandler(async (event) => {
  const staff = await requireBarberOrAbove(event);
  const cutoff = new Date(Date.now() - PENDING_TTL_MS);
  const rows = await db.orm.public.PaymentTransaction
    .where((row) => and(row.status.eq("PENDENTE"), row.createdAt.gte(cutoff)))
    .select("id", "appointmentId", "planId", "customerId", "method", "grossAmount", "createdAt")
    .include("appointment", (rel) => rel.select("scheduledAt", "barberId"))
    .orderBy((row) => row.createdAt.asc())
    .limit(100)
    .all();
  // Barbeiro só vê cobranças das próprias comandas.
  const visible = staff.role === "BARBER" ? rows.filter((row) => row.appointment?.barberId === staff.barberId) : rows;
  const customerIds = [...new Set(visible.map((row) => row.customerId).filter((id): id is string => Boolean(id)))];
  const customers = customerIds.length
    ? await db.orm.public.Customer.where((row) => row.id.in(customerIds)).select("id", "name").all()
    : [];
  return visible.map((row) => ({
    id: row.id,
    kind: row.planId ? "PLANO" : "COMANDA",
    method: row.method,
    grossAmount: Number(row.grossAmount),
    createdAt: row.createdAt,
    scheduledAt: row.appointment?.scheduledAt ?? null,
    customerName: customers.find((customer) => customer.id === row.customerId)?.name ?? "Cliente",
  }));
});
