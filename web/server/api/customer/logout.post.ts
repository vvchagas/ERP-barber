import { clearCustomerSession } from "../../utils/customerSession";

export default defineEventHandler((event) => {
  clearCustomerSession(event);
  return { authenticated: false };
});
