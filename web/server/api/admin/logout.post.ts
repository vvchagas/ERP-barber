import { clearAdminSession, requireStaffSession } from "../../utils/adminSession";
import { clearCustomerSession } from "../../utils/customerSession";
import { writeAccessLog } from "../../utils/accessLog";

export default defineEventHandler(async (event) => {
  const staff = await requireStaffSession(event);
  await writeAccessLog(event, true, `logout_${staff.role.toLowerCase()}`, staff.email ?? undefined);
  if (staff.role === "ADMIN") clearAdminSession(event);
  else clearCustomerSession(event);
  return { unlocked: false };
});
