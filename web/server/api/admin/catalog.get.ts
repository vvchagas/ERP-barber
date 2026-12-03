import { db } from "../../utils/prisma";
import { requireManagerSession } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const staff = await requireManagerSession(event);
  await writeAccessLog(event, true, "admin_catalog_access", "admin-session");
  const [barbers, services, plans] = await Promise.all([
    staff.role === "ADMIN"
      ? db.orm.public.Barber.orderBy((row) => row.createdAt.asc()).all()
      : db.orm.public.Barber.select("id", "name", "specialty", "bio", "photoUrl", "active").orderBy((row) => row.createdAt.asc()).all(),
    db.orm.public.Service.orderBy((row) => row.createdAt.asc()).all(),
    db.orm.public.SubscriptionPlan.orderBy((row) => row.createdAt.asc()).all(),
  ]);
  return {
    barbers: barbers.map((barber) => ({
      ...barber,
      ...("commissionRate" in barber ? { commissionRate: Number(barber.commissionRate) } : {}),
    })),
    services: services.map((service) => ({
      ...service,
      price: Number(service.price),
      promoPrice: service.promoPrice === null ? null : Number(service.promoPrice),
    })),
    plans: plans.map((plan) => ({
      ...plan,
      price: Number(plan.price),
      promoPrice: plan.promoPrice === null ? null : Number(plan.promoPrice),
    })),
  };
});
