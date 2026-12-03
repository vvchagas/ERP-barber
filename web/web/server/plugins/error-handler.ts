export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("error", (error, context) => {
    // O erro do Prisma (P2021/P2022 = schema defasado) vem em `cause`; sem logá-lo o 500 fica opaco.
    const cause = (error as { cause?: { code?: unknown; message?: unknown } }).cause;
    const detail = String(cause?.message ?? error.message ?? "").split("\n").filter(Boolean).slice(-2).join(" ").slice(0, 300);
    console.error("[API_ERROR]", context.event?.path || "unknown", error.name, cause?.code ?? "", detail);
  });
});
