import { createHash } from "node:crypto";
import { prisma } from "../../utils/prisma";
import { getCustomerSessionIdentity, clearCustomerSession } from "../../utils/customerSession";
import { clearAdminSession } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Sessão do cliente não encontrada" });
  const customer = await prisma.customer.findUnique({ where: { id: identity.id } });
  if (!customer || customer.anonymizedAt) throw createError({ statusCode: 404, statusMessage: "Cliente não encontrado" });

  const anonymousPhone = `deleted_${createHash("sha256").update(`${customer.id}:${Date.now()}`).digest("hex").slice(0, 32)}`;
  const anonymousEmail = `${anonymousPhone}@anonymized.invalid`;
  await prisma.$transaction([
    prisma.appointment.updateMany({
      where: { customerId: customer.id },
      data: { notes: "" },
    }),
    prisma.customer.update({
      where: { id: customer.id },
      data: {
        name: "Cliente Excluído",
        phone: anonymousPhone,
        email: anonymousEmail,
        googleId: null,
        avatarUrl: null,
        passwordHash: null,
        passwordSalt: null,
        notes: "",
        silentCut: false,
        silentPreference: false,
        favoriteBarberId: null,
        anonymizedAt: new Date(),
      },
    }),
    prisma.pushSubscription.deleteMany({ where: { customerId: customer.id } }),
    prisma.customerSubscription.updateMany({
      where: { customerId: customer.id, active: true },
      data: { active: false },
    }),
  ]);
  if (customer.role === "ADMIN") clearAdminSession(event);
  clearCustomerSession(event);
  await writeAccessLog(event, true, "lgpd_customer_anonymized", customer.id);
  return { deleted: true };
});
