import { z } from "zod";
import { getHeader, getRequestIP } from "h3";
import { db } from "../../../../utils/prisma";
import { requireOwnerAdmin } from "../../../../utils/adminSession";

const bodySchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  barberId: z.string().min(1).max(191).optional(),
}).strict();

export default defineEventHandler(async (event) => {
  const owner = await requireOwnerAdmin(event);
  const inviteId = getRouterParam(event, "id");
  if (!inviteId) throw createError({ statusCode: 400, statusMessage: "Convite inválido." });

  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Decisão de aprovação inválida." });

  const result = await db.transaction(async (tx) => {
    const invite = await tx.orm.public.RoleInvite.whereUnique({ id: inviteId }).select("id", "targetRole", "status", "requestedByCustomerId").first();
    if (!invite) throw createError({ statusCode: 404, statusMessage: "Solicitação não encontrada." });
    if (invite.status !== "PENDING_APPROVAL" || !invite.requestedByCustomerId) {
      throw createError({ statusCode: 409, statusMessage: "Esta solicitação já foi analisada ou não está válida." });
    }

    const customer = await tx.orm.public.Customer.whereUnique({ id: invite.requestedByCustomerId }).select("id", "name", "email", "role", "anonymizedAt").first();
    if (!customer || customer.anonymizedAt || customer.role !== "CUSTOMER") {
      throw createError({ statusCode: 409, statusMessage: "A conta solicitante não está mais elegível para aprovação." });
    }

    let barberId: string | null = null;
    if (parsed.data.action === "APPROVE" && invite.targetRole === "BARBER") {
      barberId = parsed.data.barberId ?? null;
      if (!barberId) {
        throw createError({ statusCode: 400, statusMessage: "Selecione o perfil de barbeiro que será vinculado." });
      }
      // Valida antes do claim: barberId inexistente violaria a FK de selectedBarberId (500).
      const available = await tx.orm.public.Barber.where({ id: barberId, active: true, customerId: null }).select("id").first();
      if (!available) {
        throw createError({ statusCode: 409, statusMessage: "O perfil de barbeiro não está disponível para vinculação." });
      }
    }

    const claimed = await tx.orm.public.RoleInvite.where({
        id: invite.id,
        status: "PENDING_APPROVAL",
        requestedByCustomerId: customer.id,
      }).updateAndCount({
        status: parsed.data.action === "APPROVE" ? "APPROVED" : "REJECTED",
        selectedBarberId: parsed.data.action === "APPROVE" ? barberId : null,
      });
    if (claimed !== 1) {
      throw createError({ statusCode: 409, statusMessage: "A solicitação já foi analisada." });
    }

    if (parsed.data.action === "APPROVE") {
      if (barberId) {
        const linked = await tx.orm.public.Barber.where({ id: barberId, active: true, customerId: null }).updateAndCount({ customerId: customer.id });
        if (linked !== 1) {
          throw createError({ statusCode: 409, statusMessage: "O perfil de barbeiro não está disponível para vinculação." });
        }
      }
      await tx.orm.public.Customer.whereUnique({ id: customer.id }).update({ role: invite.targetRole });
    }

    await tx.orm.public.AccessLog.create({
        ip: getRequestIP(event, { xForwardedFor: true }) || "unknown",
        userAgent: getHeader(event, "user-agent") || "unknown",
        username: owner.email,
        authorized: true,
        reason: `role_invite_${parsed.data.action.toLowerCase()}_${invite.targetRole.toLowerCase()}`,
      });

    return {
      action: parsed.data.action,
      role: invite.targetRole,
      customerName: customer.name,
      customerEmail: customer.email,
    };
  });

  return { reviewed: true, ...result };
});
