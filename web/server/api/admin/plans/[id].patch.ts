import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireManagerSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { isValidPromo, planPatchSchema } from "../../../utils/adminCatalogSchemas";
import { readJsonBody } from "../../../utils/requestValidation";

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  const id = z.string().min(1).max(191).safeParse(getRouterParam(event, "id"));
  const parsed = planPatchSchema.safeParse(await readBody(event));
  if (!id.success || !parsed.success) throw createError({ statusCode: 400, statusMessage: "Dados do plano inválidos" });
  const current = await db.orm.public.SubscriptionPlan.whereUnique({ id: id.data }).first();
  if (!current) throw createError({ statusCode: 404, statusMessage: "Plano não encontrado" });
  const { price: requestedPrice, ...changes } = parsed.data;
  const price = requestedPrice ?? Number(current.price);
  const promoPrice = parsed.data.promoPrice === undefined
    ? current.promoPrice === null ? null : Number(current.promoPrice)
    : parsed.data.promoPrice;
  if (!isValidPromo(price, promoPrice)) {
    throw createError({ statusCode: 400, statusMessage: "O preço promocional deve ser menor que o original" });
  }
  const cutCredits = parsed.data.cutCredits ?? current.cutCredits;
  const beardCredits = parsed.data.beardCredits ?? current.beardCredits;
  if (cutCredits + beardCredits < 1) {
    throw createError({ statusCode: 400, statusMessage: "O plano precisa incluir ao menos um crédito" });
  }
  const plan = await db.orm.public.SubscriptionPlan.whereUnique({ id: current.id }).update({
      ...changes,
      ...(requestedPrice === undefined ? {} : { price: String(requestedPrice) }),
      promoPrice: promoPrice === null ? null : String(promoPrice),
      promoLabel: promoPrice === null ? null : parsed.data.promoLabel ?? current.promoLabel ?? "PROMOÇÃO",
      servicesPerMonth: cutCredits + beardCredits,
    });
  if (!plan) throw createError({ statusCode: 404, statusMessage: "Plano não encontrado" });
  await createAdminNotification({
    type: "TEAM_UPDATE",
    title: "Clube VIP atualizado",
    message: `Os dados do plano ${plan.name} foram atualizados.`,
    metadata: { resource: "plan", id: plan.id, action: "updated" },
  });
  await writeAccessLog(event, true, "admin_plan_updated", "admin-session");
  return plan;
});
