import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireManagerSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  const id = z.string().min(1).max(191).safeParse(getRouterParam(event, "id"));
  if (!id.success) throw createError({ statusCode: 400, statusMessage: "Plano inválido" });
  const plan = await db.orm.public.SubscriptionPlan.whereUnique({ id: id.data }).first();
  if (!plan) throw createError({ statusCode: 404, statusMessage: "Plano não encontrado" });
  const [customers, subscriptions, payments] = await Promise.all([
    db.orm.public.Customer.where({ subscriptionId: plan.id }).aggregate((agg) => ({ total: agg.count() })).then(({ total }) => total),
    db.orm.public.CustomerSubscription.where({ planId: plan.id }).aggregate((agg) => ({ total: agg.count() })).then(({ total }) => total),
    db.orm.public.PaymentTransaction.where({ planId: plan.id }).aggregate((agg) => ({ total: agg.count() })).then(({ total }) => total),
  ]);
  const archived = customers + subscriptions + payments > 0;
  if (archived) {
    await db.orm.public.SubscriptionPlan.whereUnique({ id: plan.id }).update({ active: false });
  } else {
    await db.orm.public.SubscriptionPlan.whereUnique({ id: plan.id }).delete();
  }
  await createAdminNotification({
    type: "TEAM_UPDATE",
    title: "Clube VIP atualizado",
    message: `O plano ${plan.name} foi removido do catálogo ativo.`,
    metadata: { resource: "plan", id: plan.id, action: "deleted" },
  });
  await writeAccessLog(event, true, "admin_plan_deleted", "admin-session");
  return { deleted: true, archived };
});
