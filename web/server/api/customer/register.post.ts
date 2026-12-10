import { z } from "zod";
import { db } from "../../utils/prisma";
import { hashPassword } from "../../utils/password";
import { consumeRateLimit } from "../../utils/rateLimit";
import { setCustomerSessionCookie } from "../../utils/customerSession";
import { createAdminNotification } from "../../utils/adminNotifications";
import { secretMatches } from "../../utils/magicKey";
import { getOwnerEmail, getPrivateConfigValue } from "../../utils/serverConfig";
import { readJsonBody } from "../../utils/requestValidation";

const bodySchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().regex(/^[0-9()+ -]{10,20}$/),
  password: z.string().min(8).max(128),
  adminUsername: z.string().trim().max(200).optional(),
  adminPassword: z.string().max(512).optional(),
  lgpdConsent: z.literal(true),
});

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || "unknown";
  const rate = await consumeRateLimit(`customer-register:${ip}`);
  if (!rate.allowed) {
    setResponseHeader(event, "Retry-After", rate.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas. Aguarde." });
  }
  const result = await readJsonBody(event, bodySchema);
  const normalizedEmail = result.email.trim().toLowerCase();
  const ownerEmail = getOwnerEmail(event);
  const isOwner = ownerEmail.length > 0 && normalizedEmail === ownerEmail;
  if (isOwner && (
    !secretMatches(result.adminUsername ?? "", getPrivateConfigValue(event, "adminUser"))
    || !secretMatches(result.adminPassword ?? "", getPrivateConfigValue(event, "adminPassword"))
  )) {
    throw createError({ statusCode: 403, statusMessage: "Credenciais mestras inválidas." });
  }
  const existingEmail = await db.orm.public.Customer.where((row) => row.email.ilike(normalizedEmail)).select("id", "passwordHash").first();
  if (existingEmail && !existingEmail.passwordHash) {
    throw createError({
      statusCode: 409,
      statusMessage: "Este e-mail está vinculado ao Google. Entre com Google ou crie uma senha no perfil.",
    });
  }
  if (existingEmail) throw createError({ statusCode: 409, statusMessage: "E-mail já cadastrado. Faça login." });
  const existingPhone = await db.orm.public.Customer.where({ phone: result.phone }).select("id").first();
  if (existingPhone) throw createError({ statusCode: 409, statusMessage: "Já existe uma conta com este telefone." });
  const credentials = hashPassword(result.password);
  let createdCustomer = null;
  try {
    createdCustomer = await db.transaction(async (tx) => {
      const created = await tx.orm.public.Customer.create({
          name: result.name,
          email: normalizedEmail,
          phone: result.phone,
          role: isOwner ? "ADMIN" : "CUSTOMER",
          passwordHash: credentials.hash,
          passwordSalt: credentials.salt,
          lgpdConsent: true,
          lgpdConsentAt: new Date(),
        });
      try {
        await createAdminNotification({
          type: "CUSTOMER_NEW",
          title: "Novo cadastro de cliente",
          message: `${created.name} criou uma conta.`,
          metadata: { customerId: created.id },
        }, tx);
      } catch (notifyErr) {
        console.error("[REGISTER_NOTIFY_FAIL]", notifyErr instanceof Error ? notifyErr.message : String(notifyErr));
      }
      return { id: created.id, phone: created.phone };
    });
  } catch (error) {
    if (typeof error === "object" && error && "sqlState" in error && error.sqlState === "23505") {
      throw createError({ statusCode: 409, statusMessage: "E-mail ou telefone já cadastrado." });
    }
    throw error;
  }
  if (!createdCustomer) throw createError({ statusCode: 500, statusMessage: "Não foi possível criar a conta." });
  await setCustomerSessionCookie(event, { id: createdCustomer.id, role: isOwner ? "ADMIN" : "CUSTOMER" });
  return { created: true };
});
