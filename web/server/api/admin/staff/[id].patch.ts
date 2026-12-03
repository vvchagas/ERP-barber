import { z } from "zod";
import { prisma } from "../../../utils/prisma";
import { getBarberIdForPhone, requireOwnerAdminSession } from "../../../utils/adminSession";
import { getOwnerEmail } from "../../../utils/serverConfig";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";

const idSchema = z.string().min(1).max(191);
const bodySchema = z.object({ role: z.enum(["CUSTOMER", "BARBER", "MANAGER"]) }).strict();

export default defineEventHandler(async (event) => {
  const owner = await requireOwnerAdminSession(event);
  const id = idSchema.safeParse(getRouterParam(event, "id"));
  const body = bodySchema.safeParse(await readBody(event));
  if (!id.success || !body.success) throw createError({ statusCode: 400, statusMessage: "Dados de equipe invÃ¡lidos" });

  const target = await prisma.customer.findUnique({
    where: { id: id.data },
    select: { id: true, name: true, email: true, phone: true, role: true, anonymizedAt: true },
  });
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

  const updated = await prisma.$transaction(async (tx) => {
    if (barberId) {
      const barber = await tx.barber.findUnique({ where: { id: barberId }, select: { customerId: true } });
      if (barber?.customerId && barber.customerId !== target.id) {
        throw createError({ statusCode: 409, statusMessage: "Este perfil de barbeiro já está vinculado a outra conta." });
      }
      await tx.barber.update({ where: { id: barberId }, data: { customerId: target.id } });
    }
    const member = await tx.customer.update({
      where: { id: target.id },
      data: { role: body.data.role },
      select: { id: true, name: true, email: true, phone: true, role: true },
    });
    const now = new Date();
    await tx.roleInvite.updateMany({
      where: { usedAt: null, expiresAt: { gt: now } },
      data: { expiresAt: now },
    });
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
