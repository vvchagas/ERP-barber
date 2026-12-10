import { z } from "zod";
import { requireManagerSession } from "../../../utils/adminSession";
import { writeAccessLog } from "../../../utils/accessLog";
import { createAdminNotification } from "../../../utils/adminNotifications";
import { readJsonBody } from "../../../utils/requestValidation";

const bodySchema = z.object({ label: z.string().trim().max(80).default("Teste manual") }).strict();

export default defineEventHandler(async (event) => {
  await requireManagerSession(event);
  const parsed = { data: await readJsonBody(event, bodySchema) };
  await createAdminNotification({
    type: "PAYMENT_TEST",
    title: "Simulação de pagamento",
    message: `Evento de teste: ${parsed.data.label}. Nenhum valor financeiro foi registrado.`,
    metadata: { simulated: true, label: parsed.data.label },
  });
  await writeAccessLog(event, true, "payment_test_simulated", "admin-session");
  return { simulated: true };
});
