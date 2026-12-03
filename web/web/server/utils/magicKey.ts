import { createHash, timingSafeEqual } from "node:crypto";
import type { H3Event } from "h3";
import { getPrivateConfigValue } from "./serverConfig";

export function secretMatches(value: string, expected: string | undefined): boolean {
  const normalizedExpected = expected?.trim();
  if (!normalizedExpected) return false;
  const valueDigest = createHash("sha256").update(value).digest();
  const expectedDigest = createHash("sha256").update(normalizedExpected).digest();
  return timingSafeEqual(valueDigest, expectedDigest);
}

export function magicKeyMatches(event: H3Event, value: string): boolean {
  return secretMatches(value, getPrivateConfigValue(event, "magicKey"));
}
