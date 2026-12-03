import { prisma } from "../../../utils/prisma";
import { requireOwnerAdmin } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";

// Dados de clientes (LGPD): só o dono, nunca MANAGER/BARBER.
export default defineEventHandler(async (event) => {
  await requireOwnerAdmin(event);
  await writeAccessLog(event, true, "admin_customers_access", "admin-session");
  return prisma.customer.findMany({
    where: { anonymizedAt: null },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      createdAt: true,
      subscriptions: {
        where: { active: true, expiresAt: { gt: new Date() } },
        select: { id: true, remainingCredits: true, expiresAt: true, plan: { select: { name: true } } },
        orderBy: { expiresAt: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
});
