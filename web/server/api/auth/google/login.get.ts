import { createHash, randomBytes } from "node:crypto";
import { deleteCookie, getQuery, sendRedirect, setCookie } from "h3";
import { getGoogleOAuthConfig } from "../../../utils/googleOAuth";

const STATE_COOKIE = "google_oauth_state";
const VERIFIER_COOKIE = "google_oauth_verifier";
const CONSENT_COOKIE = "google_oauth_signup_consent";
const REDIRECT_COOKIE = "google_oauth_redirect";
const INVITE_CODE = /^NC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

function getInviteRedirect(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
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

export default defineEventHandler(async (event) => {
  try {
    const config = getGoogleOAuthConfig(event);
    if (!config.clientId || !config.clientSecret) throw new Error("GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET ausentes");
    // Import dinamico: se o Prisma falhar ao carregar, vira redirect em vez de 500.
    const { hasValidCustomerSessionSecret } = await import("../../../utils/customerSession");
    if (!hasValidCustomerSessionSecret(event)) throw new Error("SESSION_SECRET ou ADMIN_SESSION_SECRET ausente ou curto");

    const state = randomBytes(24).toString("hex");
    const verifier = randomBytes(32).toString("base64url");
    const cookieOptions = {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: config.origin.startsWith("https://"),
      path: "/",
      maxAge: 600,
    };
    deleteCookie(event, CONSENT_COOKIE, { path: "/" });
    deleteCookie(event, REDIRECT_COOKIE, { path: "/" });
    setCookie(event, STATE_COOKIE, state, cookieOptions);
    setCookie(event, VERIFIER_COOKIE, verifier, cookieOptions);
    if (getQuery(event).intent === "signup") setCookie(event, CONSENT_COOKIE, state, cookieOptions);
    const inviteRedirect = getInviteRedirect(getQuery(event).redirect);
    if (inviteRedirect) setCookie(event, REDIRECT_COOKIE, inviteRedirect, cookieOptions);

    const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorizationUrl.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      prompt: "select_account",
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();

    return sendRedirect(event, authorizationUrl.toString(), 302);
  } catch (err: unknown) {
    console.error("[GOOGLE_LOGIN_FAIL]", err instanceof Error ? err.message : String(err));
    for (const name of [STATE_COOKIE, VERIFIER_COOKIE, CONSENT_COOKIE, REDIRECT_COOKIE]) {
      deleteCookie(event, name, { path: "/" });
    }
    return sendRedirect(event, "/login?oauthError=CONFIG", 302);
  }
});
