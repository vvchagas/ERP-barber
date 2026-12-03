import { prisma } from "../../utils/prisma";
import { requireManagerSession } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const staff = await requireManagerSession(event);
  await writeAccessLog(event, true, "admin_catalog_access", "admin-session");
  const [barbers, services, plans] = await Promise.all([
    staff.role === "ADMIN"
      ? prisma.barber.findMany({ orderBy: { createdAt: "asc" } })
      : prisma.barber.findMany({
        select: { id: true, name: true, specialty: true, bio: true, photoUrl: true, active: true },
        orderBy: { createdAt: "asc" },
      }),
    prisma.service.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.subscriptionPlan.findMany({ orderBy: { createdAt: "asc" } }),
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
