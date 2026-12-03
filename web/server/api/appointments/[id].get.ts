import { z } from "zod";
import { db } from "../../utils/prisma";
import { getStaffSession } from "../../utils/adminSession";
import { getCustomerSessionIdentity } from "../../utils/customerSession";

const paramsSchema = z.object({ id: z.string().min(1).max(191) });

export default defineEventHandler(async (event) => {
  const parsed = paramsSchema.safeParse({ id: getRouterParam(event, "id") });
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Identificador inválido" });
  const customerIdentity = await getCustomerSessionIdentity(event);
  const staff = await getStaffSession(event);
  if (staff?.role === "BARBER") throw createError({ statusCode: 403, statusMessage: "Acesso nao autorizado" });
  const isManager = staff?.role === "ADMIN" || staff?.role === "MANAGER";
  if (!customerIdentity && !isManager) throw createError({ statusCode: 401, statusMessage: "Entre na sua conta para ver este pagamento" });

  const appointment = await db.orm.public.Appointment.whereUnique({ id: parsed.data.id }).include("barber", (rel) => rel.select("name", "specialty", "photoUrl")).include("services", (rel) => rel.include("service", (rel) => rel.select("name"))).include("payments", (rel) => rel.where((row) => row.status.in(["PENDENTE", "CONFIRMADO"])).orderBy((row) => row.createdAt.desc()).limit(1)).first();
  if (!appointment) throw createError({ statusCode: 404, statusMessage: "Agendamento não encontrado" });
  if (!isManager && customerIdentity?.id !== appointment.customerId) {
    throw createError({ statusCode: 403, statusMessage: "Você não pode visualizar este agendamento" });
  }
  return {
    id: appointment.id,
    scheduledAt: appointment.scheduledAt,
    status: appointment.status,
    barber: appointment.barber,
    services: appointment.services.map((item) => ({
      name: item.service?.name ?? "Serviço removido",
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
    })),
    total: appointment.services.reduce((sum, item) => sum + Math.round(Number(item.unitPrice) * 100) * item.quantity, 0) / 100,
    paymentStatus: appointment.payments[0]?.status ?? null,
  };
});
