import { z } from "zod";
import { prisma } from "../../utils/prisma";
import { verifyPassword } from "../../utils/password";
import { consumeRateLimit } from "../../utils/rateLimit";
import { setCustomerSessionCookie } from "../../utils/customerSession";
import { getOwnerEmail } from "../../utils/serverConfig";

const bodySchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
}).strict();

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event) || "unknown";
  const rate = await consumeRateLimit(`customer-login:${ip}`);
  if (!rate.allowed) {
    setResponseHeader(event, "Retry-After", rate.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas" });
  }
  const result = bodySchema.safeParse(await readBody(event));
  if (!result.success) throw createError({ statusCode: 400, statusMessage: "Dados de login inválidos" });
  const normalizedEmail = result.data.email.trim().toLowerCase();
  const customer = await prisma.customer.findFirst({
    where: { email: { equals: normalizedEmail, mode: "insensitive" }, anonymizedAt: null },
  });
  if (customer && !customer.passwordHash) {
    throw createError({
      statusCode: 401,
      statusMessage: "Esta conta está vinculada ao Google. Entre com o botão Continuar com Google ou defina uma senha nas configurações.",
    });
  }
  if (
    !customer
    || !customer.passwordHash
    || !customer.passwordSalt
    || !verifyPassword(result.data.password, customer.passwordSalt, customer.passwordHash)
  ) {
    throw createError({ statusCode: 401, statusMessage: "E-mail ou senha inválidos" });
  }
  const ownerEmail = getOwnerEmail(event);
  let role = customer.role;
  if (ownerEmail && customer.email.trim().toLowerCase() === ownerEmail && role !== "ADMIN") {
    const updated = await prisma.customer.update({ where: { id: customer.id }, data: { role: "ADMIN" }, select: { role: true } });
    role = updated.role;
  }
  await setCustomerSessionCookie(event, { id: customer.id, role });
  return { authenticated: true };
});
