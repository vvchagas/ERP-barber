const STATUS_MESSAGES: Record<number, string> = {
  401: "Credenciais inválidas.",
  403: "Você não tem permissão para esta ação.",
  409: "Horário indisponível.",
  429: "Muitas tentativas. Aguarde.",
  500: "Erro interno no servidor.",
};

// Motivos HTTP genéricos (padrão do Nitro/h3) não ajudam o usuário: cai no mapa por status.
const GENERIC_REASONS = new Set([
  "bad request",
  "unauthorized",
  "forbidden",
  "not found",
  "conflict",
  "too many requests",
  "internal server error",
  "server error",
]);
// Prefixo técnico do ofetch: `[POST] "/api/x": 401 Unauthorized`.
const FETCH_PREFIX = /^\[[A-Z]+\]\s+"[^"]*":\s*(?:\d{3}\s*)?/;

interface ApiErrorShape {
  statusCode?: number;
  status?: number;
  data?: {
    statusCode?: number;
    statusMessage?: string;
  };
  response?: {
    status?: number;
    _data?: {
      statusMessage?: string;
    };
  };
}

function friendlyText(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const value = text.replace(FETCH_PREFIX, "").trim();
  return value && !GENERIC_REASONS.has(value.toLowerCase()) && !value.includes("/api/") ? value : null;
}

export function useApiError() {
  function message(error: unknown, fallback = "Não foi possível concluir a solicitação."): string {
    if (!error || typeof error !== "object") {
      console.error("[API_ERROR]", String(error));
      return fallback;
    }

    const apiError = error as ApiErrorShape;
    const status = apiError.statusCode ?? apiError.status ?? apiError.data?.statusCode ?? apiError.response?.status;
    // Detalhe técnico só no console; nunca na tela.
    console.error("[API_ERROR]", status ?? "sem-resposta", error instanceof Error ? error.message : "");

    const statusMessage = friendlyText(apiError.data?.statusMessage ?? apiError.response?._data?.statusMessage);
    if (statusMessage) return statusMessage;
    return status ? STATUS_MESSAGES[status] ?? fallback : fallback;
  }

  return { message };
}
