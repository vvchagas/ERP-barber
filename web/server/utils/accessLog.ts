import type { H3Event } from "h3";
import { getHeader, getRequestIP } from "h3";
import { db } from "./prisma";

export async function writeAccessLog(
  event: H3Event,
  authorized: boolean,
  reason: string,
  username?: string,
): Promise<void> {
  await db.orm.public.AccessLog.create({
      ip: getRequestIP(event, { xForwardedFor: true }) || "unknown",
      userAgent: getHeader(event, "user-agent") || "unknown",
      username: username || null,
      authorized,
      reason,
    });
}
