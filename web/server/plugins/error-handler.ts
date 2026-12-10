import { H3Error } from "h3";
import { toHttpError, logServerError, maskSecrets } from "../utils/safeHandler";

export default defineNitroPlugin((nitroApp) => {
  // Normalize unhandled errors into safe HTTP errors (Prisma/Zod/transient -> 4xx/503).
  nitroApp.h3App.options.onError = (error, event) => {
    const h3 = error instanceof H3Error ? error : toHttpError(error);
    // Ensure we never leak internal details in statusMessage for 5xx
    if (h3.statusCode >= 500) {
      logServerError(event, error);
      h3.statusMessage = h3.statusMessage && h3.statusCode < 500 ? h3.statusMessage : "Erro interno no servidor.";
    }
    // Mask any accidental secret in message
    if (h3.statusMessage) h3.statusMessage = maskSecrets(h3.statusMessage);

    const status = h3.statusCode || 500;
    const message = h3.statusMessage || "Erro interno no servidor.";
    // When a fetch/request already has a JSON response (e.g. thrown by $fetch), prefer it
    const body = {
      statusCode: status,
      statusMessage: message,
      ...(h3.data && typeof h3.data === "object" ? { data: h3.data } : {}),
    };

    event.node.res.statusCode = status;
    event.node.res.setHeader("content-type", "application/json; charset=utf-8");
    event.node.res.end(JSON.stringify(body));
  };

  nitroApp.hooks.hook("error", (error, { event }) => {
    // Extra logging (stack) for diagnosis; safeHandler already logs, but this catches edge cases.
    const status = (error as any)?.statusCode;
    if (typeof status === "number" && status < 500) return;
    // already logged by onError/logServerError in most cases
  });
});
