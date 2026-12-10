import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { deleteCookie, getCookie, getQuery, sendRedirect, type H3Event } from "h3";
import type { CustomerRole } from "../../../utils/customerSession";
import { getOwnerEmail } from "../../../utils/serverConfig";
import { getGoogleOAuthConfig } from "../../../utils/googleOAuth";
import { and, not, or } from "@prisma/orm-postgres/orm-client";
import { parseQuery } from "../../../utils/requestValidation";

const STATE_COOKIE = "google_oauth_state";
const VERIFIER_COOKIE = "google_oauth_verifier";
const CONSENT_COOKIE = "google_oauth_signup_consent";
const REDIRECT_COOKIE = "google_oauth_redirect";
const HEX_STATE = /^[a-f0-9]{48}$/;
const INVITE_CODE = /^NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

type Step = "QUERY" | "STATE" | "CONFIG" | "TOKEN" | "USERINFO" | "PRISMA" | "CONSENT" | "SESSION" | "DENIED";

const querySchema = z.object({
  state: z.string().regex(HEX_STATE),
  code: z.string().min(1).max(2048).optional(),
  error: z.string().optional(),
});
const tokenSchema = z.object({ access_token: z.string().min(1) });
const userInfoSchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().email().max(254),
  email_verified: z.literal(true),
  name: z.string().trim().min(1).max(200).optional(),
  picture: z.string().url().max(2048).startsWith("https://").optional(),
});

function clearOAuthCookies(event: H3Event): void {
  for (const name of [STATE_COOKIE, VERIFIER_COOKIE, CONSENT_COOKIE, REDIRECT_COOKIE]) {
    deleteCookie(event, name, { path: "/" });
  }
}

function getInviteRedirect(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const redirect = new URL(value, "https://local.invalid");
    const code = redirect.searchParams.get("code");
    if (
      redirect.origin !== "https://local.invalid"
      || redirect.pathname !== "/convite-equipe"
      || redirect.hash
      || [...redirect.searchParams].length !== 1
      || !code
      || !INVITE_CODE.test(code)
    ) return undefined;
    return `/convite-equipe?code=${encodeURIComponent(code)}`;
  } catch {
    return undefined;
  }
}

function stateMatches(received: string, expected: string | undefined): boolean {
  if (!expected || !HEX_STATE.test(expected) || !HEX_STATE.test(received)) return false;
  return timingSafeEqual(Buffer.from(received, "hex"), Buffer.from(expected, "hex"));
}

/** Nunca devolve o objeto de erro inteiro: o FetchError carrega o body com o client_secret. */
function describeError(err: unknown): unknown {
  if (err && typeof err === "object") {
    const { data, message } = err as { data?: unknown; message?: unknown };
    return data ?? message ?? String(err);
  }
  return String(err);
}

export default defineEventHandler(async (event) => {
  let step: Step = "QUERY";
  try {
    const parsedQuery = querySchema.safeParse(getQuery(event));
    if (!parsedQuery.success) throw new Error("Parametros do callback invalidos");
    const { state, code, error: googleError } = parsedQuery.data;

    step = "STATE";
    const expectedState = getCookie(event, STATE_COOKIE);
    const consentCookie = getCookie(event, CONSENT_COOKIE);
    const redirectCookie = getCookie(event, REDIRECT_COOKIE);
    clearOAuthCookies(event);
    if (!stateMatches(state, expectedState)) throw new Error("State do OAuth nao confere");
    const signupConsent = stateMatches(state, consentCookie);
    const inviteRedirect = getInviteRedirect(redirectCookie);
    if (googleError) return sendRedirect(event, "/login?oauthError=DENIED", 302);
    if (!code) {
      step = "QUERY";
      throw new Error("Callback sem code");
    }

    step = "CONFIG";
    const config = getGoogleOAuthConfig(event);
    if (!config.clientId || !config.clientSecret) throw new Error("GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET ausentes");

    step = "TOKEN";
    const verifier = getCookie(event, VERIFIER_COOKIE);
    if (!verifier || !/^[A-Za-z0-9_-]{43}$/.test(verifier)) throw new Error("Verifier PKCE ausente ou invalido");
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const tokenBody: unknown = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok) {
      const googleFailure = (tokenBody ?? {}) as { error?: string; error_description?: string };
      throw new Error(`Google token ${tokenRes.status}: error=${googleFailure.error} error_description=${googleFailure.error_description} redirect_uri=${config.redirectUri}`);
    }
    const accessToken = tokenSchema.parse(tokenBody).access_token;

    step = "USERINFO";
    const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!userInfoRes.ok) throw new Error(`Google userinfo ${userInfoRes.status}`);
    const parsedUser = userInfoSchema.safeParse(await userInfoRes.json().catch(() => null));
    if (!parsedUser.success) throw new Error("Conta Google sem e-mail verificado");
    const userInfo = parsedUser.data;
    const email = userInfo.email.trim().toLowerCase();
    const isOwner = Boolean(getOwnerEmail(event) && email === getOwnerEmail(event));

    // Import dinâmico: falhas ao carregar o banco viram redirect em vez de 500.
    step = "PRISMA";
    const [{ db }, { createAdminNotification }, session] = await Promise.all([
      import("../../../utils/prisma"),
      import("../../../utils/adminNotifications"),
      import("../../../utils/customerSession"),
    ]);
    if (!session.hasValidCustomerSessionSecret(event)) {
      step = "SESSION";
      throw new Error("SESSION_SECRET ou ADMIN_SESSION_SECRET ausente ou curto");
    }

    step = "PRISMA";
    const customer: { id: string; role: CustomerRole; name: string; isNew: boolean } = await db.transaction(async (tx) => {
      const matches = await tx.orm.public.Customer.where((row) => or(row.googleId.eq(userInfo.sub), row.email.ilike(email))).limit(2).all();
      if (matches.length > 1) throw new Error("Conta Google bate com mais de um cliente");
      const existing = matches[0];
      if (existing?.anonymizedAt) throw new Error("Conta anonimizada nao pode ser restaurada pelo Google");
      if (existing?.googleId && existing.googleId !== userInfo.sub) throw new Error("E-mail ja vinculado a outra conta Google");

      if (existing) {
        const updated = await tx.orm.public.Customer.whereUnique({ id: existing.id }).select("id", "role", "name").update({
            googleId: existing.googleId ?? userInfo.sub,
            avatarUrl: existing.avatarUrl || userInfo.picture,
            ...(isOwner ? { role: "ADMIN" as const } : {}),
            ...(signupConsent ? { lgpdConsent: true, lgpdConsentAt: new Date() } : {}),
          });
        if (!updated) throw new Error("Conta Google nao encontrada para atualizacao");
        return { ...updated, isNew: false };
      }

      if (!signupConsent) {
        step = "CONSENT";
        throw new Error("Criar conta com Google exige consentimento de privacidade");
      }
      const created = await tx.orm.public.Customer.select("id", "role", "name").create({
          name: userInfo.name || email.split("@")[0] || "Cliente Google",
          email,
          phone: null,
          passwordHash: null,
          passwordSalt: null,
          googleId: userInfo.sub,
          avatarUrl: userInfo.picture,
          role: isOwner ? "ADMIN" : "CUSTOMER",
          lgpdConsent: true,
          lgpdConsentAt: new Date(),
        });
      return { ...created, isNew: true };
    });

    // Fora da transacao: falha de notificacao nao pode derrubar o login.
    if (customer.isNew) {
      try {
        await createAdminNotification({
          type: "CUSTOMER_NEW",
          title: "Novo cadastro de cliente",
          message: `${customer.name} criou uma conta com o Google.`,
          metadata: { customerId: customer.id },
        });
      } catch (notifyErr: unknown) {
        console.error("[GOOGLE_CALLBACK_NOTIFY_FAIL]", describeError(notifyErr));
      }
    }

    step = "SESSION";
    await session.setCustomerSessionCookie(event, customer);
    const destination = customer.role === "ADMIN"
      ? "/admin/login"
      : customer.role === "MANAGER" || customer.role === "BARBER"
        ? "/admin"
        : inviteRedirect ?? "/";
    return sendRedirect(event, destination, 302);
  } catch (err: unknown) {
    console.error("[GOOGLE_CALLBACK_FAIL]", step, describeError(err));
    return sendRedirect(event, `/login?oauthError=${encodeURIComponent(step)}`, 302);
  }
});
