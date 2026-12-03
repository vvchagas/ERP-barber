import { getHeader, type H3Event } from "h3";

interface GoogleOAuthRuntimeConfig {
  googleClientId?: unknown;
  googleClientSecret?: unknown;
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  origin: string;
  redirectUri: string;
  isHttps: boolean;
}

const LOCAL_HOSTS = new Set(["localhost:3000", "127.0.0.1:3000"]);
const VERCEL_HOST = /^[a-z0-9-]+\.vercel\.app$/;

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Valida o host contra a whitelist e devolve a origem usada no login e no callback. */
function resolveOrigin(event: H3Event): { origin: string; isHttps: boolean } {
  const forwardedHost = getHeader(event, "x-forwarded-host")?.split(",")[0]?.trim();
  const host = (forwardedHost || getHeader(event, "host") || "").toLowerCase();
  const isLocal = LOCAL_HOSTS.has(host);
  if (!isLocal && !VERCEL_HOST.test(host)) {
    throw new Error(`Host nao permitido para OAuth: ${host || "(vazio)"}`);
  }

  const forwardedProto = getHeader(event, "x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const protocol = forwardedProto || (isLocal ? "http" : "https");
  if (protocol !== (isLocal ? "http" : "https")) {
    throw new Error(`Protocolo ${protocol} nao permitido para o host ${host}`);
  }
  return { origin: `${protocol}://${host}`, isHttps: !isLocal };
}

/** Lança se o host for inválido: chame dentro de try/catch. */
export function getGoogleOAuthConfig(event: H3Event): GoogleOAuthConfig {
  const runtime = useRuntimeConfig(event) as GoogleOAuthRuntimeConfig;
  const { origin, isHttps } = resolveOrigin(event);
  return {
    clientId: trimmed(runtime.googleClientId) || trimmed(process.env.GOOGLE_CLIENT_ID),
    clientSecret: trimmed(runtime.googleClientSecret) || trimmed(process.env.GOOGLE_CLIENT_SECRET),
    origin,
    redirectUri: `${origin}/api/auth/google/callback`,
    isHttps,
  };
}
