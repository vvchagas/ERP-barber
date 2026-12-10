import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireOwnerAdminSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { barberCreateSchema } from "../../../utils/adminCatalogSchemas";
import { readJsonBody } from "../../../utils/requestValidation";

export default defineEventHandler(async (event) => {
  await requireOwnerAdminSession(event);
  const parsed = { data: await readJsonBody(event, barberCreateSchema) };
  const barber = await db.orm.public.Barber.create(parsed.data);
  await createAdminNotification({
    type: "TEAM_UPDATE",
    title: "Equipe atualizada",
    message: `${barber.name} foi adicionado(a) à equipe.`,
    metadata: { resource: "barber", id: barber.id, action: "created" },
  });
  await writeAccessLog(event, true, "admin_barber_created", "admin-session");
  return barber;
});
