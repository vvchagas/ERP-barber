import { prisma } from "../../../utils/prisma";
import { requireOwnerAdminSession } from "../../../utils/adminSession";

export default defineEventHandler(async (event) => {
  await requireOwnerAdminSession(event);
  return prisma.customer.findMany({
    where: { role: { in: ["BARBER", "MANAGER"] }, anonymizedAt: null },
    select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
});
