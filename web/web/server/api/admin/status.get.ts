import { getStaffSession, type StaffRole } from "../../utils/adminSession";

// Fonte única das abas do painel: o front só monta o que vier daqui.
const TABS_BY_ROLE: Record<StaffRole, string[]> = {
  BARBER: ["agenda", "caixa"],
  MANAGER: ["caixa", "agenda", "catalogo"],
  ADMIN: ["caixa", "agenda", "equipe", "catalogo", "clientes"],
};

export default defineEventHandler(async (event) => {
  const staff = await getStaffSession(event);
  return {
    unlocked: staff !== null,
    role: staff?.role ?? null,
    tabs: staff ? TABS_BY_ROLE[staff.role] : [],
  };
});
