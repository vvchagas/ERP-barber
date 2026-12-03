import { z } from "zod";
import { prisma } from "../../utils/prisma";
import { hashPassword } from "../../utils/password";
import { consumeRateLimit } from "../../utils/rateLimit";
import { setCustomerSessionCookie } from "../../utils/customerSession";
import { createAdminNotification } from "../../utils/adminNotifications";
import { secretMatches } from "../../utils/magicKey";
import { getOwnerEmail, getPrivateConfigValue } from "../../utils/serverConfig";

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
  const ip = getRequestIP(event) || "unknown";
  const rate = await consumeRateLimit(`customer-register:${ip}`);
  if (!rate.allowed) {
    setResponseHeader(event, "Retry-After", rate.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas" });
  }
  const result = bodySchema.safeParse(await readBody(event));
  if (!result.success) throw createError({ statusCode: 400, statusMessage: "Dados de cadastro inválidos" });
  const normalizedEmail = result.data.email.trim().toLowerCase();
  const ownerEmail = getOwnerEmail(event);
  const isOwner = ownerEmail.length > 0 && normalizedEmail === ownerEmail;
  if (isOwner && (
    !secretMatches(result.data.adminUsername ?? "", getPrivateConfigValue(event, "adminUser"))
    || !secretMatches(result.data.adminPassword ?? "", getPrivateConfigValue(event, "adminPassword"))
  )) {
    throw createError({ statusCode: 403, statusMessage: "Credenciais mestras invÃ¡lidas" });
  }
  const existingEmail = await prisma.customer.findFirst({
    where: { email: { equals: normalizedEmail, mode: "insensitive" } },
    select: { passwordHash: true },
  });
  if (existingEmail && !existingEmail.passwordHash) {
    throw createError({
      statusCode: 409,
      statusMessage: "Este e-mail está vinculado ao Google. Entre com Google ou crie uma senha no perfil.",
    });
  }
  if (existingEmail) throw createError({ statusCode: 409, statusMessage: "E-mail já cadastrado. Faça login." });
  const existingPhone = await prisma.customer.findUnique({ where: { phone: result.data.phone }, select: { id: true } });
  if (existingPhone) throw createError({ statusCode: 409, statusMessage: "Já existe uma conta com este telefone" });
  const credentials = hashPassword(result.data.password);
  let createdCustomer: { id: string; phone: string | null } | null = null;
  try {
    createdCustomer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          name: result.data.name,
          email: normalizedEmail,
          phone: result.data.phone,
          role: isOwner ? "ADMIN" : "CUSTOMER",
          passwordHash: credentials.hash,
          passwordSalt: credentials.salt,
          lgpdConsent: true,
          lgpdConsentAt: new Date(),
        },
      });
      await createAdminNotification({
        type: "CUSTOMER_NEW",
        title: "Novo cadastro de cliente",
        message: `${created.name} criou uma conta.`,
        metadata: { customerId: created.id },
      }, tx);
      return { id: created.id, phone: created.phone };
    });
  } catch (error: unknown) {
    if (typeof error === "object" && error && "code" in error && error.code === "P2002") {
      throw createError({ statusCode: 409, statusMessage: "E-mail já cadastrado. Faça login." });
    }
    throw error;
  }
  if (!createdCustomer) throw createError({ statusCode: 500, statusMessage: "Não foi possível criar a conta" });
  await setCustomerSessionCookie(event, { id: createdCustomer.id, role: isOwner ? "ADMIN" : "CUSTOMER" });
  return { created: true };
});
