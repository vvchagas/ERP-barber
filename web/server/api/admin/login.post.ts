import { z } from "zod";
import { db } from "../../utils/prisma";
import { consumeRateLimit } from "../../utils/rateLimit";
import { writeAccessLog } from "../../utils/accessLog";
import { createAdminSession, hasValidAdminSessionSecret } from "../../utils/adminSession";
import { getCustomerSessionIdentity } from "../../utils/customerSession";
import { secretMatches } from "../../utils/magicKey";
import { getOwnerEmail, getPrivateConfigValue } from "../../utils/serverConfig";

const bodySchema = z.object({
  username: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(512),
}).strict();

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || "unknown";
  const rate = await consumeRateLimit(`admin-login:${ip}`);
  if (!rate.allowed) {
    await writeAccessLog(event, false, "rate_limit");
    setResponseHeader(event, "Retry-After", rate.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas" });
  }

  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) {
    await writeAccessLog(event, false, "invalid_body");
    throw createError({ statusCode: 400, statusMessage: "Dados invÃ¡lidos" });
  }

  const identity = await getCustomerSessionIdentity(event);
  const customer = identity
    ? await db.orm.public.Customer.whereUnique({ id: identity.id }).select("id", "email", "role", "anonymizedAt").first()
    : null;
  const ownerEmail = getOwnerEmail(event);
  if (
    !customer
    || customer.anonymizedAt !== null
    || !ownerEmail
    || customer.email?.trim().toLowerCase() !== ownerEmail
  ) {
    await writeAccessLog(event, false, "owner_customer_session_required");
    throw createError({ statusCode: 401, statusMessage: "Entre com a conta do proprietÃ¡rio antes de continuar" });
  }

  const username = getPrivateConfigValue(event, "adminUser");
  const password = getPrivateConfigValue(event, "adminPassword");
  if (
    !secretMatches(parsed.data.username, username)
    || !secretMatches(parsed.data.password, password)
  ) {
    await writeAccessLog(event, false, "invalid_admin_credentials", customer.email ?? undefined);
    throw createError({ statusCode: 401, statusMessage: "Credenciais invÃ¡lidas" });
  }
  if (!hasValidAdminSessionSecret(event)) {
    throw createError({ statusCode: 503, statusMessage: "SessÃ£o administrativa nÃ£o configurada" });
  }

  if (customer.role !== "ADMIN") {
    await db.orm.public.Customer.whereUnique({ id: customer.id }).update({ role: "ADMIN" });
  }
  await writeAccessLog(event, true, "login_success", customer.email ?? username);
  createAdminSession(event, customer.id, username, password);
  return { unlocked: true, role: "ADMIN" as const };
});
