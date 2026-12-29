import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getCustomerSessionIdentity } from "../../utils/customerSession";
import { db } from "../../utils/prisma";
import { consumeRateLimit } from "../../utils/rateLimit";
import { createAdminNotification } from "../../utils/adminNotifications";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

const CODE_PATTERN = /^NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const bodySchema = z.object({ code: z.string().trim().toUpperCase().regex(CODE_PATTERN) }).strict();

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Entre na sua conta para resgatar o convite." });

  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: "Use o formato NC-XXXX-XXXX." });
  }
  const ip = getRequestIP(event, { xForwardedFor: true }) || "unknown";
  const rate = await consumeRateLimit(`redeem-invite:${identity.id}:${ip}`, 5, 15 * 60 * 1000);
  // Teto por IP: impede trocar de conta para contornar o limite por conta.
  const ipRate = rate.allowed ? await consumeRateLimit(`redeem-invite-ip:${ip}`, 15, 15 * 60 * 1000) : rate;
  if (!ipRate.allowed) {
    setResponseHeader(event, "Retry-After", ipRate.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas. Aguarde." });
  }

  const submittedHash = createHash("sha256").update(parsed.data.code).digest();
  const codeHash = submittedHash.toString("hex");
  const invite = await db.orm.public.RoleInvite.where({ codeHash }).select("id", "codeHash", "targetRole", "status", "expiresAt", "usedAt").first();
  const decoded = invite ? Buffer.from(invite.codeHash, "hex") : Buffer.alloc(0);
  const compared = decoded.length === submittedHash.length ? decoded : Buffer.alloc(submittedHash.length);
  const hashMatches = timingSafeEqual(compared, submittedHash);

  const result = await db.transaction(async (tx) => {
    await tx.query(tx.raw.sql`SELECT "id" FROM "Customer" WHERE "id" = ${identity.id} FOR UPDATE`
      .returnsRow({ id: "pg/text@1" })
      .build());
    const now = new Date();
    const customer = await tx.orm.public.Customer.whereUnique({ id: identity.id }).select("id", "name", "email", "phone", "role", "anonymizedAt", "inviteFailedAttempts", "inviteLockedUntil").first();
    if (!customer || customer.anonymizedAt) {
      throw createError({ statusCode: 401, statusMessage: "Sessão do cliente inválida." });
    }
    if (customer.inviteLockedUntil && customer.inviteLockedUntil > now) {
      throw createError({ statusCode: 429, statusMessage: "Resgates bloqueados por segurança. Tente novamente mais tarde." });
    }
    if (customer.role !== "CUSTOMER") {
      throw createError({ statusCode: 403, statusMessage: "Somente contas de cliente podem solicitar acesso à equipe." });
    }

    const validInvite = Boolean(
      invite
      && hashMatches
      && invite.status === "ACTIVE"
      && invite.usedAt === null
      && invite.expiresAt > now
      && (invite.targetRole === "BARBER" || invite.targetRole === "MANAGER"),
    );
    if (!validInvite || !invite) {
      const attempts = customer.inviteLockedUntil && customer.inviteLockedUntil <= now
        ? 1
        : customer.inviteFailedAttempts + 1;
      const isLocked = attempts >= 3;
      await tx.orm.public.Customer.whereUnique({ id: customer.id }).update({
          inviteFailedAttempts: isLocked ? 0 : attempts,
          inviteLockedUntil: isLocked ? new Date(now.getTime() + 60 * 60 * 1000) : null,
        });
      if (invite) {
        await tx.orm.public.RoleInvite.where({ id: invite.id }).updateAndCount((row, { fns }) => ({
          failedAttempts: fns.raw`${row.failedAttempts} + 1`.returns("pg/int4@1"),
        }));
      }
      await tx.orm.public.AccessLog.create({
          ip,
          userAgent: getHeader(event, "user-agent") || "unknown",
          username: customer.name,
          authorized: false,
          reason: isLocked ? "role_invite_lockout" : "role_invite_invalid",
        });
      if (isLocked) {
        await createAdminNotification({
          type: "SECURITY_ALERT",
          title: "Bloqueio de resgate de convite",
          message: "Uma conta foi temporariamente bloqueada após tentativas inválidas de resgate de convite.",
          metadata: { cause: "invite_bruteforce" },
        }, tx);
      }
      return { invalid: true, locked: isLocked };
    }

    const claimed = await tx.orm.public.RoleInvite.where((row) => and(row.id.eq(invite.id), row.status.eq("ACTIVE"), row.usedAt.eq(null), row.expiresAt.gt(now))).updateAndCount({
        status: "PENDING_APPROVAL",
        requestedByCustomerId: customer.id,
        requestedAt: now,
        usedAt: now,
        usedByCustomerId: customer.id,
      });
    if (claimed !== 1) {
      throw createError({ statusCode: 409, statusMessage: "Este convite já foi usado ou está aguardando aprovação." });
    }

    await tx.orm.public.Customer.whereUnique({ id: customer.id }).update({ inviteFailedAttempts: 0, inviteLockedUntil: null });
    await tx.orm.public.AccessLog.create({
        ip,
        userAgent: getHeader(event, "user-agent") || "unknown",
        username: customer.email,
        authorized: true,
        reason: `role_invite_approval_requested_${invite.targetRole}`,
      });
    await createAdminNotification({
      type: "TEAM_UPDATE",
      title: "Solicitação de acesso à equipe",
      message: `${customer.name} (${customer.email}) solicitou o cargo ${invite.targetRole} com o código ${parsed.data.code}.`,
      metadata: {
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: customer.email,
        inviteId: invite.id,
        code: parsed.data.code,
        requestedRole: invite.targetRole,
      },
    }, tx);
    return { requested: true, role: invite.targetRole };
  });

  if ("invalid" in result) {
    throw createError({
      statusCode: result.locked ? 429 : 400,
      statusMessage: result.locked
        ? "Conta bloqueada para resgates por uma hora após três tentativas inválidas."
        : "Convite inválido ou expirado.",
    });
  }
  return { requested: true, status: "PENDING_APPROVAL", role: result.role };
});
