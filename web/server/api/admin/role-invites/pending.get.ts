import { db } from "../../../utils/prisma";
import { requireOwnerAdmin } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";

export default defineEventHandler(async (event) => {
  await requireOwnerAdmin(event);
  await writeAccessLog(event, true, "role_invite_requests_access", "owner-admin");

  const [requests, barbers] = await Promise.all([
    db.orm.public.RoleInvite.where({ status: "PENDING_APPROVAL" }).select("id", "targetRole", "requestedAt").include("requestedBy", (rel) => rel.select("id", "name", "email", "phone")).orderBy((row) => row.requestedAt.asc()).all(),
    db.orm.public.Barber.where({ active: true, customerId: null }).select("id", "name").orderBy((row) => row.name.asc()).all(),
  ]);

  return {
    requests: requests.flatMap((invite) => invite.requestedBy ? [{
        id: invite.id,
        targetRole: invite.targetRole,
        requestedAt: invite.requestedAt,
        customer: invite.requestedBy,
      }] : []),
    barbers,
  };
});
