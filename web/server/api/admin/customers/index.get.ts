import { db } from "../../../utils/prisma";
import { requireOwnerAdmin } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

// Dados de clientes (LGPD): só o dono, nunca MANAGER/BARBER.
export default defineEventHandler(async (event) => {
  await requireOwnerAdmin(event);
  await writeAccessLog(event, true, "admin_customers_access", "admin-session");
  return db.orm.public.Customer.where({ anonymizedAt: null }).select("id", "name", "phone", "email", "createdAt").include("subscriptions", (rel) => rel.select("id", "remainingCredits", "expiresAt").where((row) => and(row.active.eq(true), row.expiresAt.gt(new Date()))).orderBy((row) => row.expiresAt.asc())).orderBy((row) => row.createdAt.desc()).limit(200).all();
});
