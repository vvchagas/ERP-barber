import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireOwnerAdminSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { barberPatchSchema } from "../../../utils/adminCatalogSchemas";
import { readJsonBody } from "../../../utils/requestValidation";

export default defineEventHandler(async (event) => {
  await requireOwnerAdminSession(event);
  const id = z.string().min(1).max(191).safeParse(getRouterParam(event, "id"));
  const parsed = barberPatchSchema.safeParse(await readBody(event));
  if (!id.success || !parsed.success) throw createError({ statusCode: 400, statusMessage: "Dados do barbeiro inválidos" });
  const barber = await db.orm.public.Barber.whereUnique({ id: id.data }).update(parsed.data);
  if (!barber) throw createError({ statusCode: 404, statusMessage: "Barbeiro não encontrado" });
  await createAdminNotification({
    type: "TEAM_UPDATE",
    title: "Equipe atualizada",
    message: `Os dados de ${barber.name} foram atualizados.`,
    metadata: { resource: "barber", id: barber.id, action: "updated" },
  });
  await writeAccessLog(event, true, "admin_barber_updated", "admin-session");
  return barber;
});
