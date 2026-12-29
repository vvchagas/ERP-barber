import { createHmac, timingSafeEqual } from "node:crypto";
import type { H3Event } from "h3";
import { getPrivateConfigValue } from "./serverConfig";

export type QuickAction = "confirm" | "cancel";

function sign(event: H3Event, id: string, action: QuickAction, scheduledAt: Date): string {
  const secret = getPrivateConfigValue(event, "adminSessionSecret");
  if (secret.length < 32) throw new Error("ADMIN_SESSION_SECRET must contain at least 32 characters");
  // Prefixo separa este HMAC dos demais usos do mesmo segredo; o horário prende o link ao horário marcado
  // (remarcou, o link antigo morre).
  return createHmac("sha256", secret).update(`quick-action:${id}:${action}:${scheduledAt.getTime()}`).digest("base64url");
}

export const signQuickAction = sign;

export function isValidQuickActionSignature(event: H3Event, id: string, action: QuickAction, scheduledAt: Date, signature: string): boolean {
  let expected: string;
  try {
    expected = sign(event, id, action, scheduledAt);
  } catch {
    return false;
  }
  const actual = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}
