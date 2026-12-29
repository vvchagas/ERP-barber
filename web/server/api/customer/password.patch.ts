import { z } from "zod";
import { db } from "../../utils/prisma";
import { getCustomerSessionIdentity, setCustomerSessionCookie } from "../../utils/customerSession";
import { hashPassword, verifyPassword } from "../../utils/password";

const bodySchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: z.string().min(8).max(128),
}).strict();

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Sessão do cliente não encontrada" });

  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Dados de senha inválidos" });

  const customer = await db.orm.public.Customer.whereUnique({ id: identity.id }).select("id", "role", "googleId", "passwordHash", "passwordSalt", "anonymizedAt").first();
  if (!customer || customer.anonymizedAt) {
    throw createError({ statusCode: 401, statusMessage: "Sessão inválida" });
  }

  if (customer.passwordHash && customer.passwordSalt) {
    if (!parsed.data.currentPassword) {
      throw createError({ statusCode: 400, statusMessage: "Informe a senha atual" });
    }
    if (!verifyPassword(parsed.data.currentPassword, customer.passwordSalt, customer.passwordHash)) {
      throw createError({ statusCode: 401, statusMessage: "Senha atual incorreta" });
    }
  } else if (customer.passwordHash || customer.passwordSalt) {
    throw createError({ statusCode: 500, statusMessage: "Credenciais da conta inconsistentes" });
  } else if (!customer.googleId) {
    throw createError({ statusCode: 409, statusMessage: "Não é possível definir a senha para esta conta." });
  }

  const credentials = hashPassword(parsed.data.newPassword);
  await db.orm.public.Customer.whereUnique({ id: customer.id }).update({ passwordHash: credentials.hash, passwordSalt: credentials.salt });
  await setCustomerSessionCookie(event, { id: customer.id, role: customer.role });
  return { updated: true };
});
