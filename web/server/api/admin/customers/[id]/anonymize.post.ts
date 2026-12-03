import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import { db } from "../../../../utils/prisma";
import { requireOwnerAdminSession } from "../../../../utils/adminSession";
import { writeAccessLog } from "../../../../utils/accessLog";

const paramSchema = z.object({ id: z.string().min(1).max(191) });

export default defineEventHandler(async (event) => {
  await requireOwnerAdminSession(event);
  const params = paramSchema.safeParse(getRouterParam(event, "id") ? { id: getRouterParam(event, "id") } : {});
  if (!params.success) throw createError({ statusCode: 400, statusMessage: "Cliente inválido" });

  const customer = await db.orm.public.Customer.whereUnique({ id: params.data.id }).first();
  if (!customer) throw createError({ statusCode: 404, statusMessage: "Cliente não encontrado" });
  const salt = randomBytes(16).toString("hex");
  const anonymousHash = createHash("sha256").update(`${customer.id}:${salt}`).digest("hex");

  await db.orm.public.Customer.whereUnique({ id: customer.id }).update({
      name: `Cliente anonimizado ${anonymousHash.slice(0, 8)}`,
      phone: `anon-${anonymousHash.slice(0, 24)}`,
      email: `anon-${anonymousHash}@anonymized.invalid`,
      notes: "",
      passwordHash: null,
      passwordSalt: null,
      anonymousHash,
    });
  await db.orm.public.Appointment.where({ customerId: customer.id }).updateAndCount({ notes: "" });
  await db.orm.public.PushSubscription.where({ customerId: customer.id }).deleteAndCount();
  await writeAccessLog(event, true, "customer_anonymized", undefined);
  return { anonymized: true };
});
