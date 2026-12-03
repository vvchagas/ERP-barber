import { z } from "zod";
import { prisma } from "../../utils/prisma";
import { consumeRateLimit } from "../../utils/rateLimit";
import { getCustomerSessionIdentity } from "../../utils/customerSession";

const bodySchema = z.object({
  endpoint: z.url().max(2048).refine((value) => value.startsWith("https://")),
  keys: z.object({
    p256dh: z.string().min(10).max(255),
    auth: z.string().min(10).max(255),
  }).strict(),
}).strict();

export default defineEventHandler(async (event) => {
  const identity = await getCustomerSessionIdentity(event);
  if (!identity) throw createError({ statusCode: 401, statusMessage: "Entre na sua conta para ativar lembretes." });
  const limit = await consumeRateLimit(`push-subscribe:${identity.id}`, 10, 15 * 60 * 1000);
  if (!limit.allowed) {
    setResponseHeader(event, "Retry-After", limit.retryAfterSeconds);
    throw createError({ statusCode: 429, statusMessage: "Muitas tentativas. Aguarde." });
  }
  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Assinatura de notificação inválida." });

  const { endpoint, keys } = parsed.data;
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { customerId: identity.id, endpoint, p256dh: keys.p256dh, auth: keys.auth },
    update: { customerId: identity.id, p256dh: keys.p256dh, auth: keys.auth },
  });
  return { subscribed: true };
});
