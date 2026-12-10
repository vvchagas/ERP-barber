import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { H3Event } from "h3";
import { deleteCookie, getCookie, setCookie } from "h3";
import { db } from "./prisma";
import { getOwnerEmail, getPrivateConfigValue } from "./serverConfig";
import { getCustomerSessionIdentity } from "./customerSession";
import { and, not, or } from "@prisma/orm-postgres/orm-client";

const ADMIN_COOKIE = "admin_session";
const ADMIN_SESSION_SECONDS = 60 * 60 * 8;

export type StaffRole = "ADMIN" | "MANAGER" | "BARBER";

export interface StaffSession {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: StaffRole;
  barberId: string | null;
}

function secret(event: H3Event): string {
  const value = getPrivateConfigValue(event, "adminSessionSecret");
  if (value.length < 32) {
    throw new Error("ADMIN_SESSION_SECRET must contain at least 32 characters");
  }
  return value;
}

export function hasValidAdminSessionSecret(event: H3Event): boolean {
  try {
    secret(event);
    return true;
  } catch {
    return false;
  }
}

function sign(event: H3Event, payload: string): string {
  return createHmac("sha256", secret(event)).update(payload).digest("base64url");
}

function isValidSignature(event: H3Event, payload: string, signature: string): boolean {
  let expected: string;
  try {
    expected = sign(event, payload);
  } catch {
    return false;
  }
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return signatureBuffer.length === expectedBuffer.length
    && timingSafeEqual(signatureBuffer, expectedBuffer);
}

function readSignedPayload(event: H3Event, cookieName: string): Record<string, unknown> | null {
  const token = getCookie(event, cookieName);
  if (!token) return null;
  const separator = token.lastIndexOf(".");
  if (separator <= 0) { deleteCookie(event, cookieName, { path: "/" }); return null; }
  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  if (!isValidSignature(event, payload, signature)) { deleteCookie(event, cookieName, { path: "/" }); return null; }

  try {
    const data: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data || typeof data !== "object") return null;
    const claims = data as Record<string, unknown>;
    if (typeof claims.expiresAt !== "number" || !Number.isFinite(claims.expiresAt) || claims.expiresAt <= Math.floor(Date.now() / 1000)) { deleteCookie(event, cookieName, { path: "/" }); return null; }
    return claims;
  } catch {
    deleteCookie(event, cookieName, { path: "/" });
    return null;
  }
}

interface AdminSessionClaims {
  customerId: string;
  username: string;
  credentialHash: string;
}

function getAdminSessionClaims(event: H3Event): AdminSessionClaims | null {
  try {
    const claims = readSignedPayload(event, ADMIN_COOKIE);
    if (!claims) return null;
    if (
      typeof claims.customerId === "string"
      && typeof claims.username === "string"
      && typeof claims.credentialHash === "string"
    ) {
      return {
        customerId: claims.customerId,
        username: claims.username,
        credentialHash: claims.credentialHash,
      };
    }
    return null;
  } catch {
    deleteCookie(event, ADMIN_COOKIE, { path: "/" });
    return null;
  }
}

function credentialFingerprint(username: string, password: string): string {
  return createHash("sha256").update(`${username}\0${password}`).digest("hex");
}

function isOwnerCredentialProofValid(event: H3Event, claims: AdminSessionClaims): boolean {
  const username = getPrivateConfigValue(event, "adminUser");
  const password = getPrivateConfigValue(event, "adminPassword");
  if (!username || !password || claims.username !== username) return false;
  const actual = Buffer.from(claims.credentialHash, "hex");
  const expected = Buffer.from(credentialFingerprint(username, password), "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function normalizedEmail(email: string | null): string {
  return email?.trim().toLowerCase() ?? "";
}

function normalizedPhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export async function getBarberIdForPhone(phone: string): Promise<string | null> {
  const barbers = await db.orm.public.Barber.where((row) => and(row.active.eq(true), row.phone.isNotNull())).select("id", "phone").orderBy((row) => row.createdAt.asc()).all();
  const matches = barbers.filter((item) => item.phone && normalizedPhone(item.phone) === normalizedPhone(phone));
  const [match] = matches;
  return matches.length === 1 && match ? match.id : null;
}

export function createAdminSession(
  event: H3Event,
  customerId: string,
  username: string,
  password: string,
): void {
  const expiresAt = Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS;
  const credentialHash = credentialFingerprint(username, password);
  const payload = Buffer.from(JSON.stringify({ customerId, username, credentialHash, expiresAt })).toString("base64url");
  setCookie(event, ADMIN_COOKIE, `${payload}.${sign(event, payload)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: ADMIN_SESSION_SECONDS,
  });
}

export async function getStaffSession(event: H3Event): Promise<StaffSession | null> {
  const adminClaims = getAdminSessionClaims(event);
  if (adminClaims && isOwnerCredentialProofValid(event, adminClaims)) {
    const admin = await db.orm.public.Customer.whereUnique({ id: adminClaims.customerId }).select("id", "name", "email", "phone", "role", "anonymizedAt").first();
    const ownerEmail = getOwnerEmail(event);
    if (
      admin?.role === "ADMIN"
      && admin.anonymizedAt === null
      && ownerEmail.length > 0
      && normalizedEmail(admin.email) === ownerEmail
    ) {
      return { ...admin, role: "ADMIN", barberId: null };
    }
    clearAdminSession(event);
  }

  const identity = await getCustomerSessionIdentity(event);
  if (!identity) return null;
  const customer = await db.orm.public.Customer.whereUnique({ id: identity.id }).select("id", "name", "email", "phone", "role", "anonymizedAt").first();
  if (
    !customer
    || customer.anonymizedAt !== null
    || (customer.role !== "MANAGER" && customer.role !== "BARBER")
  ) return null;

  const barberProfile = customer.role === "BARBER"
    ? await db.orm.public.Barber.where({ customerId: customer.id }).select("id", "active").first()
    : null;
  const barberId = barberProfile?.active ? barberProfile.id : null;
  if (customer.role === "BARBER" && !barberId) return null;
  return { ...customer, role: customer.role, barberId };
}

export async function requireStaffSession(event: H3Event): Promise<StaffSession> {
  const staff = await getStaffSession(event);
  if (!staff) throw createError({ statusCode: 403, statusMessage: "Sem permissão." });
  if (staff.role === "BARBER" && !staff.barberId) {
    throw createError({ statusCode: 403, statusMessage: "Perfil de barbeiro não vinculado." });
  }
  return staff;
}

export async function requireBarberOrAbove(event: H3Event): Promise<StaffSession> {
  return requireStaffSession(event);
}

export async function requireManagerOrOwner(event: H3Event): Promise<StaffSession> {
  const staff = await requireStaffSession(event);
  if (staff.role === "BARBER") {
    throw createError({ statusCode: 403, statusMessage: "Sem permissão." });
  }
  return staff;
}

export const requireManagerSession = requireManagerOrOwner;

export async function requireOwnerAdminSession(event: H3Event): Promise<StaffSession> {
  const claims = getAdminSessionClaims(event);
  if (!claims || !isOwnerCredentialProofValid(event, claims)) {
    throw createError({ statusCode: 403, statusMessage: "Sem permissão." });
  }

  const admin = await db.orm.public.Customer.whereUnique({ id: claims.customerId }).select("id", "name", "email", "phone", "role", "anonymizedAt").first();
  const ownerEmail = getOwnerEmail(event);
  if (
    !admin
    || admin.role !== "ADMIN"
    || admin.anonymizedAt !== null
    || !ownerEmail
    || normalizedEmail(admin.email) !== ownerEmail
  ) {
    clearAdminSession(event);
    throw createError({ statusCode: 403, statusMessage: "Sem permissão." });
  }
  return { ...admin, role: "ADMIN", barberId: null };
}

export const requireOwnerAdmin = requireOwnerAdminSession;
export const requireAdminSession = requireOwnerAdminSession;

export async function isAdminSessionValid(event: H3Event): Promise<boolean> {
  const staff = await getStaffSession(event);
  return staff?.role === "ADMIN";
}

export function clearAdminSession(event: H3Event): void {
  deleteCookie(event, ADMIN_COOKIE, { path: "/" });
}
