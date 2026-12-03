import { createHash } from "node:crypto";
import { db } from "../../utils/prisma";
import { getCustomerSessionIdentity, clearCustomerSession } from "../../utils/customerSession";
import { clearAdminSession } from "../../utils/adminSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Sessão do cliente não encontrada" });
  const customer = await db.orm.public.Customer.whereUnique({ id: identity.id }).first();
  if (!customer || customer.anonymizedAt) throw createError({ statusCode: 404, statusMessage: "Cliente não encontrado" });

  const anonymousPhone = `deleted_${createHash("sha256").update(`${customer.id}:${Date.now()}`).digest("hex").slice(0, 32)}`;
  const anonymousEmail = `${anonymousPhone}@anonymized.invalid`;
  await db.transaction(async (tx) => {
    await tx.orm.public.Appointment.where({ customerId: customer.id }).updateAndCount({ notes: "" });
    await tx.orm.public.Customer.whereUnique({ id: customer.id }).update({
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
      });
    await tx.orm.public.PushSubscription.where({ customerId: customer.id }).deleteAndCount();
    await tx.orm.public.CustomerSubscription.where({ customerId: customer.id, active: true }).updateAndCount({ active: false });
  });
  if (customer.role === "ADMIN") clearAdminSession(event);
  clearCustomerSession(event);
  await writeAccessLog(event, true, "lgpd_customer_anonymized", customer.id);
  return { deleted: true };
});
