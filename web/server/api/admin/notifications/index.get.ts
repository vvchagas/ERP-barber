import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireManagerSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";

const querySchema = z.object({
  type: z.enum([
    "APPOINTMENT_NEW",
    "APPOINTMENT_CANCELED",
    "APPOINTMENT_COMPLETED",
    "PAYMENT_CONFIRMED",
    "PAYMENT_TEST",
    "CUSTOMER_NEW",
    "VIP_SUBSCRIBED",
    "TEAM_UPDATE",
    "SECURITY_ALERT",
  ]).optional(),
  take: z.coerce.number().int().min(1).max(100).default(50),
});

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  await writeAccessLog(event, true, "admin_notifications_list", "admin-session");
  const parsed = querySchema.safeParse(getQuery(event));
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: "Filtro de notificações inválido" });
  }
  const [notifications, unreadCount] = await Promise.all([
    db.orm.public.AdminNotification
      .where(parsed.data.type ? { type: parsed.data.type } : {})
      .orderBy((row) => row.createdAt.desc())
      .limit(parsed.data.take)
      .all(),
    db.orm.public.AdminNotification.where({ read: false }).aggregate((agg) => ({ total: agg.count() })).then(({ total }) => total),
  ]);
  return { notifications, unreadCount };
});
