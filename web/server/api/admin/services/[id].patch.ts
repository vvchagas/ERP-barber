import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireManagerSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { isValidPromo, servicePatchSchema } from "../../../utils/adminCatalogSchemas";
import { readJsonBody } from "../../../utils/requestValidation";

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  const id = z.string().min(1).max(191).safeParse(getRouterParam(event, "id"));
  const parsed = servicePatchSchema.safeParse(await readBody(event));
  if (!id.success || !parsed.success) throw createError({ statusCode: 400, statusMessage: "Dados do serviço inválidos" });
  const current = await db.orm.public.Service.whereUnique({ id: id.data }).first();
  if (!current) throw createError({ statusCode: 404, statusMessage: "Serviço não encontrado" });
  const { price: requestedPrice, ...changes } = parsed.data;
  const price = requestedPrice ?? Number(current.price);
  const promoPrice = parsed.data.promoPrice === undefined
    ? current.promoPrice === null ? null : Number(current.promoPrice)
    : parsed.data.promoPrice;
  if (!isValidPromo(price, promoPrice)) {
    throw createError({ statusCode: 400, statusMessage: "O preço promocional deve ser menor que o original" });
  }
  const service = await db.orm.public.Service.whereUnique({ id: current.id }).update({
      ...changes,
      ...(requestedPrice === undefined ? {} : { price: String(requestedPrice) }),
      promoPrice: promoPrice === null ? null : String(promoPrice),
      promoLabel: promoPrice === null ? null : parsed.data.promoLabel ?? current.promoLabel ?? "PROMOÇÃO",
    });
  if (!service) throw createError({ statusCode: 404, statusMessage: "Serviço não encontrado" });
  await createAdminNotification({
    type: "TEAM_UPDATE",
    title: "Serviços e promoções atualizados",
    message: `Os dados do serviço ${service.name} foram atualizados.`,
    metadata: { resource: "service", id: service.id, action: "updated" },
  });
  await writeAccessLog(event, true, "admin_service_updated", "admin-session");
  return service;
});
