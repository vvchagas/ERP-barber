import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireManagerSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  const id = z.string().min(1).max(191).safeParse(getRouterParam(event, "id"));
  if (!id.success) throw createError({ statusCode: 400, statusMessage: "Serviço inválido" });
  const service = await db.orm.public.Service.whereUnique({ id: id.data }).first();
  if (!service) throw createError({ statusCode: 404, statusMessage: "Serviço não encontrado" });
  const { total: appointments } = await db.orm.public.AppointmentService
    .where({ serviceId: service.id })
    .aggregate((agg) => ({ total: agg.count() }));
  if (appointments > 0) {
    await db.orm.public.Service.whereUnique({ id: service.id }).update({ active: false });
  } else {
    await db.orm.public.Service.whereUnique({ id: service.id }).delete();
  }
  await createAdminNotification({
    type: "TEAM_UPDATE",
    title: "Serviços e promoções atualizados",
    message: `O serviço ${service.name} foi removido do catálogo ativo.`,
    metadata: { resource: "service", id: service.id, action: "deleted" },
  });
  await writeAccessLog(event, true, "admin_service_deleted", "admin-session");
  return { deleted: true, archived: appointments > 0 };
});
