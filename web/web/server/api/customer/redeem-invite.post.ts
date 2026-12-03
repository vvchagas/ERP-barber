import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getCustomerSessionIdentity, setCustomerSessionCookie } from "../../utils/customerSession";
import { prisma } from "../../utils/prisma";
import { consumeRateLimit } from "../../utils/rateLimit";
import { createAdminNotification } from "../../utils/adminNotifications";

const CODE_PATTERN = /^NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const bodySchema = z.object({ code: z.string().trim().toUpperCase().regex(CODE_PATTERN) }).strict();
const normalizePhone = (phone: string) => phone.replace(/\D/g, "");

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Entre na sua conta para resgatar o convite." });

  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: "Use o formato NC-XXXX-XXXX." });
  }
  const ip = getRequestIP(event) || "unknown";
  const rate = await consumeRateLimit(`redeem-invite:${identity.id}:${ip}`, 5, 15 * 60 * 1000);
  if (!rate.allowed) {
    setResponseHeader(event, "Retry-After", rate.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas. Aguarde." });
  }

  const submittedHash = createHash("sha256").update(parsed.data.code).digest();
  const codeHash = submittedHash.toString("hex");
  const invite = await prisma.roleInvite.findUnique({
    where: { codeHash },
    select: { id: true, codeHash: true, targetRole: true, expiresAt: true, usedAt: true },
  });
  const decoded = invite ? Buffer.from(invite.codeHash, "hex") : Buffer.alloc(0);
  const compared = decoded.length === submittedHash.length ? decoded : Buffer.alloc(submittedHash.length);
  const hashMatches = timingSafeEqual(compared, submittedHash);

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${identity.id} FOR UPDATE`;
    const now = new Date();
    const customer = await tx.customer.findUnique({
      where: { id: identity.id },
      select: {
        id: true,
        name: true,
        phone: true,
        role: true,
        anonymizedAt: true,
        inviteFailedAttempts: true,
        inviteLockedUntil: true,
      },
    });
    if (!customer || customer.anonymizedAt) {
      throw createError({ statusCode: 401, statusMessage: "Sessão do cliente inválida." });
    }
    if (customer.inviteLockedUntil && customer.inviteLockedUntil > now) {
      throw createError({ statusCode: 429, statusMessage: "Resgates bloqueados por segurança. Tente novamente mais tarde." });
    }
    if (customer.role === "ADMIN") {
      throw createError({ statusCode: 403, statusMessage: "O cargo do proprietário não pode ser alterado por convite." });
    }

    const validInvite = Boolean(
      invite
      && hashMatches
      && invite.usedAt === null
      && invite.expiresAt > now
      && (invite.targetRole === "BARBER" || invite.targetRole === "MANAGER"),
    );
    if (!validInvite || !invite) {
      const attempts = customer.inviteLockedUntil && customer.inviteLockedUntil <= now
        ? 1
        : customer.inviteFailedAttempts + 1;
      const isLocked = attempts >= 3;
      await tx.customer.update({
        where: { id: customer.id },
        data: {
          inviteFailedAttempts: isLocked ? 0 : attempts,
          inviteLockedUntil: isLocked ? new Date(now.getTime() + 60 * 60 * 1000) : null,
        },
      });
      if (invite) {
        await tx.roleInvite.update({
          where: { id: invite.id },
          data: { failedAttempts: { increment: 1 } },
        });
      }
      if (isLocked) {
        await tx.roleInvite.updateMany({
          where: { usedAt: null, expiresAt: { gt: now } },
          data: { expiresAt: now },
        });
      }
      await tx.accessLog.create({
        data: {
          ip,
          userAgent: getHeader(event, "user-agent") || "unknown",
          username: customer.name,
          authorized: false,
          reason: isLocked ? "role_invite_lockout" : "role_invite_invalid",
        },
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

    const claimed = await tx.roleInvite.updateMany({
      where: { id: invite.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now, usedByCustomerId: customer.id },
    });
    if (claimed.count !== 1) {
      throw createError({ statusCode: 409, statusMessage: "Este convite já foi resgatado." });
    }

    if (invite.targetRole === "BARBER") {
      const alreadyLinked = await tx.barber.findUnique({
        where: { customerId: customer.id },
        select: { id: true },
      });
      if (!alreadyLinked) {
        const phone = customer.phone;
        if (!phone) {
          throw createError({ statusCode: 409, statusMessage: "A conta ainda não está vinculada a um perfil de barbeiro." });
        }
        const candidates = await tx.barber.findMany({
          where: { active: true, phone: { not: null }, customerId: null },
          select: { id: true, phone: true },
        });
        const matchingProfiles = candidates.filter((candidate) =>
          candidate.phone && normalizePhone(candidate.phone) === normalizePhone(phone),
        );
        const [profile] = matchingProfiles;
        if (matchingProfiles.length !== 1 || !profile) {
          throw createError({ statusCode: 409, statusMessage: "A conta ainda não está vinculada a um perfil de barbeiro." });
        }
        await tx.barber.update({ where: { id: profile.id }, data: { customerId: customer.id } });
      }
    }

    await tx.customer.update({
      where: { id: customer.id },
      data: { role: invite.targetRole, inviteFailedAttempts: 0, inviteLockedUntil: null },
    });
    await tx.accessLog.create({
      data: {
        ip,
        userAgent: getHeader(event, "user-agent") || "unknown",
        username: customer.name,
        authorized: true,
        reason: `role_invite_redeemed_${invite.targetRole}`,
      },
    });
    await createAdminNotification({
      type: "TEAM_UPDATE",
      title: "Cargo de equipe ativado",
      message: `${customer.name} ativou o cargo ${invite.targetRole}.`,
      metadata: { customerId: customer.id, role: invite.targetRole },
    }, tx);
    return { role: invite.targetRole };
  });

  if ("invalid" in result) {
    throw createError({
      statusCode: result.locked ? 429 : 400,
      statusMessage: result.locked
        ? "Conta bloqueada para resgates por uma hora após três tentativas inválidas."
        : "Convite inválido ou expirado.",
    });
  }
  await setCustomerSessionCookie(event, { id: identity.id, role: result.role });
  return { redeemed: true, role: result.role };
});
