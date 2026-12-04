import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import { db } from "../../../utils/prisma";
import { requireOwnerAdmin } from "../../../utils/adminSession";
import { consumeRateLimit } from "../../../utils/rateLimit";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const bodySchema = z.object({
  targetRole: z.enum(["BARBER", "MANAGER"]),
}).strict();

export default defineEventHandler(async (event) => {
  const owner = await requireOwnerAdmin(event);
  const ip = getRequestIP(event, { xForwardedFor: true }) || "unknown";
  const limit = await consumeRateLimit(`role-invite-create:${owner.id}:${ip}`, 3, 15 * 60 * 1000);
  if (!limit.allowed) {
    setResponseHeader(event, "Retry-After", limit.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas. Aguarde." });
  }
  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: "Cargo de destino inválido." });
  }

  const chars = Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]);
  const code = `NC-${chars.slice(0, 4).join("")}-${chars.slice(4).join("")}`;
  const codeHash = createHash("sha256").update(code).digest("hex");
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.orm.public.RoleInvite.where((row) => and(row.createdByCustomerId.eq(owner.id), row.status.eq("ACTIVE"), row.usedAt.eq(null), row.expiresAt.gt(now))).updateAndCount({ status: "REVOKED", expiresAt: now });
    await tx.orm.public.RoleInvite.create({
        codeHash,
        targetRole: parsed.data.targetRole,
        createdByCustomerId: owner.id,
        expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
      });
  });
  return { code, expiresInSeconds: 15 * 60 };
});
