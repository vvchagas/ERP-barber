import { createError, readBody, getQuery, type H3Event } from "h3";
import { z } from "zod";

export async function readJsonBody<T extends z.ZodTypeAny>(event: H3Event, schema: T): Promise<z.infer<T>> {
  const body = await readBody(event).catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw createError({
      statusCode: 400,
      statusMessage: `${field}${first?.message || "Dados inválidos."}`,
      data: { issues: parsed.error.issues.map((issue) => ({ path: issue.path, message: issue.message })) },
    });
  }
  return parsed.data;
}

export function parseQuery<T extends z.ZodTypeAny>(event: H3Event, schema: T): z.infer<T> {
  const parsed = schema.safeParse(getQuery(event));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw createError({
      statusCode: 400,
      statusMessage: `${field}${first?.message || "Parâmetros inválidos."}`,
    });
  }
  return parsed.data;
}
