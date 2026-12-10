import { z } from "zod";
import { db } from "../../../utils/prisma";
import { getBarberIdForPhone, requireOwnerAdminSession } from "../../../utils/adminSession";
import { getOwnerEmail } from "../../../utils/serverConfig";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { and, not, or } from "@prisma/orm-postgres/orm-client";
import { readJsonBody } from "../../../utils/requestValidation";

const idSchema = z.string().min(1).max(191);
const bodySchema = z.object({ role: z.enum(["CUSTOMER", "BARBER", "MANAGER"]) }).strict();

export default defineEventHandler(async (event) => {
  const owner = await requireOwnerAdminSession(event);
  const id = idSchema.safeParse(getRouterParam(event, "id"));
  const body = bodySchema.safeParse(await readBody(event));
  if (!id.success || !body.success) throw createError({ statusCode: 400, statusMessage: "Dados de equipe invÃ¡lidos" });

  const target = await db.orm.public.Customer.whereUnique({ id: id.data }).select("id", "name", "email", "phone", "role", "anonymizedAt").first();
  if (
    !target
    || target.anonymizedAt !== null
    || target.role === "ADMIN"
    || target.id === owner.id
    || target.email?.trim().toLowerCase() === getOwnerEmail(event)
  ) throw createError({ statusCode: 404, statusMessage: "Membro de equipe nÃ£o encontrado" });
  const barberId = body.data.role === "BARBER" && target.phone
    ? await getBarberIdForPhone(target.phone)
    : null;
  if (body.data.role === "BARBER" && !barberId) {
    throw createError({ statusCode: 409, statusMessage: "Vincule o telefone a um perfil de barbeiro antes de alterar o cargo" });
  }

  const updated = await db.transaction(async (tx) => {
    if (barberId) {
      const barber = await tx.orm.public.Barber.whereUnique({ id: barberId }).select("customerId").first();
      if (barber?.customerId && barber.customerId !== target.id) {
        throw createError({ statusCode: 409, statusMessage: "Este perfil de barbeiro já está vinculado a outra conta." });
      }
      await tx.orm.public.Barber.whereUnique({ id: barberId }).update({ customerId: target.id });
    }
    const member = await tx.orm.public.Customer.whereUnique({ id: target.id }).select("id", "name", "email", "phone", "role").update({ role: body.data.role });
    if (!member) throw createError({ statusCode: 404, statusMessage: "Membro de equipe não encontrado" });
    const now = new Date();
    await tx.orm.public.RoleInvite.where((row) => and(row.status.eq("ACTIVE"), row.usedAt.eq(null), row.expiresAt.gt(now))).updateAndCount({ status: "REVOKED", expiresAt: now });
    await createAdminNotification({
      type: "TEAM_UPDATE",
      title: "Cargo de equipe atualizado",
      message: `${member.name} agora tem o cargo ${member.role}.`,
      metadata: { customerId: member.id, role: member.role },
    }, tx);
    return member;
  });
  await writeAccessLog(event, true, `staff_role_${body.data.role.toLowerCase()}`, updated.email ?? updated.name);
  return updated;
});
