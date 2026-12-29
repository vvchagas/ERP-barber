import { z } from "zod";
import { db } from "../../utils/prisma";
import { getCustomerSessionIdentity, setCustomerSessionCookie } from "../../utils/customerSession";
import { getOwnerEmail } from "../../utils/serverConfig";

const bodySchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().regex(/^[0-9()+ -]{10,20}$/).optional(),
  email: z.string().trim().email().max(254).toLowerCase().optional(),
  avatarUrl: z.string().max(41000).nullable().optional(),
  silentCut: z.boolean().optional(),
  favoriteBarberId: z.string().min(1).max(191).nullable().optional(),
  seniorMode: z.boolean().optional(),
  fontScale: z.enum(["100", "115", "130"]).optional(),
  theme: z.enum(["light", "dark", "high-contrast"]).optional(),
}).strict();

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Sessão do cliente não encontrada" });
  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Dados do perfil inválidos" });
  const data = parsed.data;
  if (data.avatarUrl) {
    const match = /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data.avatarUrl);
    if (!match) throw createError({ statusCode: 400, statusMessage: "O avatar deve ser uma imagem WebP válida" });
    const base64 = match[1];
    if (!base64) throw createError({ statusCode: 400, statusMessage: "O avatar está vazio" });
    const avatarBytes = Buffer.from(base64, "base64").byteLength;
    if (avatarBytes > 30 * 1024) throw createError({ statusCode: 413, statusMessage: "O avatar deve ter no máximo 30 KB" });
  }

  const customer = await db.orm.public.Customer.whereUnique({ id: identity.id }).first();
  if (!customer || customer.anonymizedAt) throw createError({ statusCode: 401, statusMessage: "Sessão inválida" });

  const ownerEmail = getOwnerEmail(event);
  const normalizedEmail = data.email?.trim().toLowerCase();
  if (customer.role === "ADMIN" && normalizedEmail !== undefined && normalizedEmail !== ownerEmail) {
    throw createError({ statusCode: 403, statusMessage: "O e-mail do proprietário deve corresponder a OWNER_EMAIL" });
  }
  if (customer.role !== "ADMIN" && ownerEmail && normalizedEmail === ownerEmail) {
    throw createError({ statusCode: 403, statusMessage: "Somente o proprietário pode usar o e-mail OWNER_EMAIL" });
  }
  if ((customer.role === "BARBER" || customer.role === "MANAGER") && data.phone && data.phone !== customer.phone) {
    throw createError({ statusCode: 403, statusMessage: "Peça ao proprietário para alterar o telefone da equipe" });
  }
  if (data.phone && data.phone !== customer.phone) {
    const owner = await db.orm.public.Customer.where({ phone: data.phone }).first();
    if (owner) throw createError({ statusCode: 409, statusMessage: "Este telefone já pertence a outro cliente" });
  }
  if (normalizedEmail) {
    const owner = await db.orm.public.Customer.where((row) => row.email.ilike(normalizedEmail)).select("id").first();
    if (owner && owner.id !== customer.id) throw createError({ statusCode: 409, statusMessage: "Este e-mail já pertence a outro cliente" });
  }

  let updated;
  try {
    updated = await db.orm.public.Customer.whereUnique({ id: customer.id }).update({
        name: data.name,
        phone: data.phone,
        email: normalizedEmail,
        avatarUrl: data.avatarUrl,
        silentCut: data.silentCut,
        silentPreference: data.silentCut,
        favoriteBarberId: data.favoriteBarberId,
        seniorMode: data.seniorMode,
        fontScale: data.fontScale,
        theme: data.theme,
      });
  } catch (error: unknown) {
    if (typeof error === "object" && error !== null && "sqlState" in error && error.sqlState === "23505") {
      throw createError({ statusCode: 409, statusMessage: "Telefone ou e-mail já pertence a outro cliente" });
    }
    throw error;
  }
  if (!updated) throw createError({ statusCode: 404, statusMessage: "Cliente não encontrado" });
  if (data.phone && data.phone !== customer.phone) {
    await setCustomerSessionCookie(event, { id: updated.id, role: updated.role });
  }

  return {
    id: updated.id,
    name: updated.name,
    phone: updated.phone,
    email: updated.email,
    avatarUrl: updated.avatarUrl,
    silentCut: updated.silentCut,
    favoriteBarberId: updated.favoriteBarberId,
    seniorMode: updated.seniorMode,
    fontScale: updated.fontScale,
    theme: updated.theme,
  };
});
