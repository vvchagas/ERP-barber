import { db } from "../../../utils/prisma";
import { requireOwnerAdminSession } from "../../../utils/adminSession";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

export default defineEventHandler(async (event) => {
  await requireOwnerAdminSession(event);
  return db.orm.public.Customer.where((row) => and(row.role.in(["BARBER", "MANAGER"]), row.anonymizedAt.eq(null))).select("id", "name", "email", "phone", "role", "createdAt").orderBy((row) => row.createdAt.asc()).all();
});
