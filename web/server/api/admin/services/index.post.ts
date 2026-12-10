import { db } from "../../../utils/prisma";
import { requireManagerSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { isValidPromo, serviceCreateSchema } from "../../../utils/adminCatalogSchemas";
import { readJsonBody } from "../../../utils/requestValidation";

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  const parsed = { data: await readJsonBody(event, serviceCreateSchema) };
  const data = parsed.data;
  if (!isValidPromo(data.price, data.promoPrice)) {
    throw createError({ statusCode: 400, statusMessage: "O preço promocional deve ser menor que o original" });
  }
  const service = await db.orm.public.Service.create({
      ...data,
      price: String(data.price),
      promoPrice: data.promoPrice == null ? null : String(data.promoPrice),
      promoLabel: data.promoPrice == null ? null : data.promoLabel || "PROMOÇÃO",
    });
  await createAdminNotification({
    type: "TEAM_UPDATE",
    title: "Serviços e promoções atualizados",
    message: `O serviço ${service.name} foi cadastrado.`,
    metadata: { resource: "service", id: service.id, action: "created" },
  });
  await writeAccessLog(event, true, "admin_service_created", "admin-session");
  return service;
});
