import { z } from "zod";

const querySchema = z.object({
  id: z.string().min(1).max(191),
  action: z.enum(["confirm", "cancel"]),
  sig: z.string().min(20).max(100),
});

// GET não altera nada (scanners de e-mail pré-carregam links): só leva à página com o botão.
export default defineEventHandler((event) => {
  const parsed = querySchema.safeParse(getQuery(event));
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "Link inválido ou expirado." });
  return sendRedirect(event, `/lembrete?${new URLSearchParams(parsed.data).toString()}`, 302);
});
