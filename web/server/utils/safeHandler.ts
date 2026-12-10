import { createError, type EventHandler, type EventHandlerRequest, type H3Event } from "h3";
import { ZodError } from "zod";

type AnyError = { code?: unknown; message?: unknown; name?: unknown; cause?: unknown; statusCode?: unknown; statusMessage?: unknown; meta?: unknown; sqlState?: unknown };

const TRANSIENT_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "57P01", "57P03", "08006", "08001", "08003",
  "P1001", "P1002", "P1017",
]);

function getCause(err: unknown): AnyError | undefined {
  if (!err || typeof err !== "object") return undefined;
  const cause = (err as AnyError).cause;
  return cause && typeof cause === "object" ? (cause as AnyError) : undefined;
}

function getCode(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  const e = err as AnyError;
  const cause = getCause(err);
  const code = e.code ?? cause?.code ?? (e as any).errno ?? (cause as any)?.errno;
  return typeof code === "string" ? code : "";
}

function getMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && typeof (err as AnyError).message === "string") return (err as AnyError).message as string;
  return String(err ?? "");
}

function isPrismaKnown(err: unknown): err is { code: string; message: string; meta?: unknown; name: string } {
  if (!err || typeof err !== "object") return false;
  const e = err as AnyError;
  const name = typeof e.name === "string" ? e.name : "";
  return (name === "PrismaClientKnownRequestError" || name.includes("Prisma")) && typeof e.code === "string" && /^P\d{4}$/.test(e.code);
}

function isTransient(err: unknown): boolean {
  const code = getCode(err);
  if (TRANSIENT_CODES.has(code)) return true;
  const msg = getMessage(err).toLowerCase();
  return msg.includes("connection terminated") || msg.includes("connection closed") || msg.includes("connection timeout")
    || msg.includes("connect etimedout") || msg.includes("econnreset") || msg.includes("fetch failed")
    || msg.includes("terminating connection") || msg.includes("the database system is starting up")
    || msg.includes("sorry, too many clients") || msg.includes("server closed the connection");
}

function isInvalidDateError(err: unknown): boolean {
  const msg = getMessage(err).toLowerCase();
  return msg.includes("invalid time value") || msg.includes("invalid date") || (msg.includes("invalid value") && msg.includes("date"));
}

export function maskSecrets(text: string): string {
  return text
    .replace(/(password|secret|token|authorization|cookie|api[_-]?key|client_secret|session)(["'\s:=]+)([^\s"',;]+)/ig, "$1$2[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/g, "Bearer [REDACTED]");
}

export function toHttpError(err: unknown): ReturnType<typeof createError> & { statusCode: number } {
  // Already an H3 error with explicit status - preserve it
  if (err && typeof err === "object" && typeof (err as AnyError).statusCode === "number") {
    const e = err as any;
    const status = Number(e.statusCode);
    // Preserve intentional 4xx/5xx created by handlers; sanitize message
    if (status >= 400 && status < 600 && typeof e.statusMessage === "string") {
      return createError({
        statusCode: status,
        statusMessage: e.statusMessage,
        data: e.data,
        cause: undefined,
      }) as any;
    }
  }

  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path?.length ? `${first.path.join(".")}: ` : "";
    return createError({
      statusCode: 400,
      statusMessage: `${field}${first?.message || "Dados inválidos."}`,
    }) as any;
  }

  if (isPrismaKnown(err)) {
    switch (err.code) {
      case "P2002": {
        const target = (err.meta as any)?.target;
        const fields = Array.isArray(target) ? target.join(", ") : typeof target === "string" ? target : "";
        return createError({
          statusCode: 409,
          statusMessage: fields ? `Registro duplicado (${fields}).` : "Registro duplicado.",
        }) as any;
      }
      case "P2025":
        return createError({ statusCode: 404, statusMessage: "Registro não encontrado." }) as any;
      case "P2003":
        return createError({ statusCode: 400, statusMessage: "Referência inválida." }) as any;
      case "P2000":
        return createError({ statusCode: 400, statusMessage: "Valor inválido para um dos campos." }) as any;
      case "P2021":
      case "P2022":
        // Schema drift - treat as service unavailable (not leaking schema names)
        console.error("[DB_SCHEMA_DRIFT]", err.code, maskSecrets(getMessage(err)));
        return createError({ statusCode: 503, statusMessage: "Serviço temporariamente indisponível. Tente novamente." }) as any;
      default:
        console.error("[PRISMA_ERROR]", err.code, maskSecrets(getMessage(err)));
        return createError({ statusCode: 500, statusMessage: "Erro interno no servidor." }) as any;
    }
  }

  if (isInvalidDateError(err)) {
    return createError({ statusCode: 400, statusMessage: "Data ou horário inválido." }) as any;
  }

  if (isTransient(err)) {
    return createError({ statusCode: 503, statusMessage: "Serviço temporariamente indisponível. Tente novamente." }) as any;
  }

  // Generic fallback
  return createError({ statusCode: 500, statusMessage: "Erro interno no servidor." }) as any;
}

export function logServerError(event: H3Event | undefined, err: unknown): void {
  const path = event?.path || "unknown";
  const e = err as AnyError;
  const cause = getCause(err);
  const code = getCode(err);
  const name = err instanceof Error ? err.name : typeof e?.name === "string" ? e.name : "Error";
  const message = maskSecrets(getMessage(err)).slice(0, 500);
  const causeMsg = cause ? maskSecrets(getMessage(cause)).slice(0, 300) : "";
  console.error("[API_ERROR]", path, name, code, message, causeMsg ? `| cause: ${causeMsg}` : "");
  if (err instanceof Error && err.stack) {
    console.error(maskSecrets(err.stack).split("\n").slice(0, 6).join("\n"));
  }
}

export function defineSafeEventHandler<T extends EventHandlerRequest, D>(
  handler: EventHandler<T, D>,
): EventHandler<T, D> {
  return defineEventHandler<T>(async (event) => {
    try {
      return await handler(event);
    } catch (err) {
      // If it's already a well-formed H3 error thrown intentionally by our code, rethrow (Nitro handles it)
      if (err && typeof err === "object" && (err as any).__h3_error__ === true && typeof (err as any).statusCode === "number") {
        const status = (err as any).statusCode;
        // Log 5xx only; 4xx are expected control flow
        if (status >= 500) logServerError(event, err);
        throw err;
      }
      logServerError(event, err);
      throw toHttpError(err);
    }
  }) as EventHandler<T, D>;
}
