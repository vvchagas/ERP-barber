import { db } from "../../utils/prisma";

export default defineEventHandler(async () => {
  const plans = await db.orm.public.SubscriptionPlan.where({ active: true }).orderBy((row) => row.price.asc()).all();
  return plans.map((plan) => ({
    ...plan,
    price: Number(plan.price),
    promoPrice: plan.promoPrice === null ? null : Number(plan.promoPrice),
  }));
});
