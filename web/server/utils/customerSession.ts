import { createHmac, timingSafeEqual } from "node:crypto";
import type { H3Event } from "h3";
import { deleteCookie, getCookie, getHeader, setCookie } from "h3";
import { db } from "./prisma";
import { getPrivateConfigValue } from "./serverConfig";

const CUSTOMER_COOKIE = "customer_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const roles = ["CUSTOMER", "BARBER", "MANAGER", "ADMIN"] as const;

export type CustomerRole = typeof roles[number];

export interface CustomerSessionIdentity {
  id: string;
  role: CustomerRole;
  barberId: string | null;
  phone: string | null;
}

interface SessionClaims {
  id: string;
  role: CustomerRole;
  barberId: string | null;
  iat: number;
  exp: number;
}

function sessionSecret(event: H3Event): string {
  const config = useRuntimeConfig(event) as unknown as Record<string, unknown>;
  const configured = typeof config.sessionSecret === "string" ? config.sessionSecret.trim() : "";
  const value = configured
    || process.env.SESSION_SECRET?.trim()
    || getPrivateConfigValue(event, "adminSessionSecret");
  if (value.length < 32) {
    throw new Error("SESSION_SECRET or ADMIN_SESSION_SECRET must contain at least 32 characters");
  }
  return value;
}

export function hasValidCustomerSessionSecret(event: H3Event): boolean {
  try {
    sessionSecret(event);
    return true;
  } catch {
    return false;
  }
}

function sign(event: H3Event, payload: string): string {
  return createHmac("sha256", sessionSecret(event)).update(payload).digest("base64url");
}

function isLocalhost(event: H3Event): boolean {
  const host = getHeader(event, "host");
  if (!host) return false;
  try {
    const hostname = new URL(`http://${host}`).hostname.toLowerCase();
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

function setSessionCookie(event: H3Event, claims: SessionClaims): void {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  setCookie(event, CUSTOMER_COOKIE, `${payload}.${sign(event, payload)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: !isLocalhost(event),
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export async function setCustomerSessionCookie(
  event: H3Event,
  customer: { id: string; role: CustomerRole },
): Promise<void> {
  const barber = customer.role === "BARBER"
    ? await db.orm.public.Barber.where({ customerId: customer.id }).select("id", "active").first()
    : null;
  const barberId = barber?.active ? barber.id : null;
  if (customer.role === "BARBER" && !barberId) {
    // Sem perfil ativo: não emite sessão de barbeiro (evita estado quebrado).
    throw createError({ statusCode: 403, statusMessage: "Perfil de barbeiro não vinculado." });
  }

  const iat = Math.floor(Date.now() / 1000);
  setSessionCookie(event, {
    id: customer.id,
    role: customer.role,
    barberId,
    iat,
    exp: iat + SESSION_SECONDS,
  });
}

function readClaims(event: H3Event): SessionClaims | null {
  const token = getCookie(event, CUSTOMER_COOKIE);
  if (!token) return null;
  const separator = token.lastIndexOf(".");
  if (separator <= 0) {
    deleteCookie(event, CUSTOMER_COOKIE, { path: "/" });
    return null;
  }

  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  let expected: string;
  try {
    expected = sign(event, payload);
  } catch {
    // segredo ausente/misconfigurado: trata como deslogado, sem 500
    return null;
  }

  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) {
    deleteCookie(event, CUSTOMER_COOKIE, { path: "/" });
    return null;
  }

  try {
    const data: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data || typeof data !== "object") {
      deleteCookie(event, CUSTOMER_COOKIE, { path: "/" });
      return null;
    }
    const claims = data as Record<string, unknown>;
    if (
      typeof claims.id !== "string"
      || claims.id.length === 0
      || typeof claims.role !== "string"
      || !roles.includes(claims.role as CustomerRole)
      || !(typeof claims.barberId === "string" || claims.barberId === null)
      || typeof claims.iat !== "number"
      || typeof claims.exp !== "number"
      || !Number.isInteger(claims.iat)
      || !Number.isInteger(claims.exp)
      || claims.iat > Math.floor(Date.now() / 1000) + 60
      || claims.exp <= Math.floor(Date.now() / 1000)
      || claims.exp <= claims.iat
      || claims.exp - claims.iat > SESSION_SECONDS
    ) {
      deleteCookie(event, CUSTOMER_COOKIE, { path: "/" });
      return null;
    }
    return {
      id: claims.id,
      role: claims.role as CustomerRole,
      barberId: claims.barberId,
      iat: claims.iat,
      exp: claims.exp,
    };
  } catch {
    deleteCookie(event, CUSTOMER_COOKIE, { path: "/" });
    return null;
  }
}

export async function getCustomerSessionIdentity(event: H3Event): Promise<CustomerSessionIdentity | null> {
  const claims = readClaims(event);
  if (!claims) return null;

  const customer = await db.orm.public.Customer.whereUnique({ id: claims.id }).select("id", "role", "phone", "anonymizedAt").first();
  if (!customer || customer.anonymizedAt || !roles.includes(customer.role as CustomerRole)) {
    clearCustomerSession(event);
    return null;
  }

  const barber = customer.role === "BARBER"
    ? await db.orm.public.Barber.where({ customerId: customer.id }).select("id", "active").first()
    : null;
  const barberId = barber?.active ? barber.id : null;
  // BARBER sem perfil ativo vinculado perde só o privilégio: continua cliente (não vira 401 em tudo).
  const role: CustomerRole = customer.role === "BARBER" && !barberId ? "CUSTOMER" : (customer.role as CustomerRole);

  return {
    id: customer.id,
    role,
    barberId,
    phone: customer.phone,
  };
}

export function isCustomerSessionValid(event: H3Event): boolean {
  return readClaims(event) !== null;
}

export function clearCustomerSession(event: H3Event): void {
  deleteCookie(event, CUSTOMER_COOKIE, { path: "/" });
}
