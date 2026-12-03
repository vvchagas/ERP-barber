import { db } from "../../utils/prisma";
import { getCustomerSessionIdentity } from "../../utils/customerSession";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Sessão do cliente não encontrada" });

  const customer = await db.orm.public.Customer.whereUnique({ id: identity.id }).include("subscriptions", (rel) => rel.include("plan").where((row) => and(row.active.eq(true), row.expiresAt.gt(new Date()))).orderBy((row) => row.expiresAt.asc())).first();
  if (!customer || customer.anonymizedAt) {
    throw createError({ statusCode: 401, statusMessage: "Sessão do cliente não encontrada" });
  }

  return {
    id: customer.id,
    role: customer.role,
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    avatarUrl: customer.avatarUrl,
    silentCut: customer.silentCut,
    silentPreference: customer.silentPreference,
    favoriteBarberId: customer.favoriteBarberId,
    seniorMode: customer.seniorMode,
    fontScale: customer.fontScale,
    theme: customer.theme,
    lgpdConsent: customer.lgpdConsent,
    lgpdConsentAt: customer.lgpdConsentAt,
    subscriptions: customer.subscriptions.map((subscription) => ({
      id: subscription.id,
      remainingCredits: subscription.remainingCredits,
      startsAt: subscription.startsAt,
      expiresAt: subscription.expiresAt,
      active: subscription.active,
      plan: {
        id: subscription.plan.id,
        name: subscription.plan.name,
        description: subscription.plan.description,
        price: Number(subscription.plan.price),
        cutCredits: subscription.plan.cutCredits,
        beardCredits: subscription.plan.beardCredits,
      },
    })),
  };
});
