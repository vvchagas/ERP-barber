import { db } from "./prisma";

let requestsSinceCleanup = 0;

export async function consumeRateLimit(
  key: string,
  limit = 5,
  windowMs = 10 * 60 * 1000,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = new Date();
  const nextReset = new Date(now.getTime() + windowMs);
  const rows = await db.query(db.raw.sql`
    INSERT INTO "RateLimitBucket" ("key", "attempts", "resetAt", "createdAt", "updatedAt")
    VALUES (${key}, 1, ${nextReset.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now.toISOString()}::timestamptz THEN 1
        ELSE "RateLimitBucket"."attempts" + 1
      END,
      "resetAt" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now.toISOString()}::timestamptz THEN ${nextReset.toISOString()}::timestamptz
        ELSE "RateLimitBucket"."resetAt"
      END,
      "updatedAt" = ${now.toISOString()}::timestamptz
    WHERE "RateLimitBucket"."resetAt" <= ${now.toISOString()}::timestamptz
       OR "RateLimitBucket"."attempts" < ${limit}
    RETURNING "attempts", "resetAt"
  `.returnsRow({
    attempts: "pg/int4@1",
    resetAt: "pg/timestamptz-date@1",
  }).build());

  requestsSinceCleanup += 1;
  if (requestsSinceCleanup >= 100) {
    requestsSinceCleanup = 0;
    const cleanupBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    await db.execute(db.raw.sql`
      DELETE FROM "RateLimitBucket"
      WHERE "resetAt" <= ${cleanupBefore}::timestamptz
    `.affectedCount().build());
  }

  if (rows.length) return { allowed: true, retryAfterSeconds: 0 };
  const state = await db.query(db.raw.sql`
    SELECT "resetAt" FROM "RateLimitBucket" WHERE "key" = ${key}
  `.returnsRow({ resetAt: "pg/timestamptz-date@1" }).build());
  const resetAt = state[0]?.resetAt;
  if (!resetAt) throw new Error("Rate-limit bucket disappeared during update");
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)),
  };
}
