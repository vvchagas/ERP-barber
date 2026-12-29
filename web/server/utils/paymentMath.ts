export type ChargeMethod = "PIX" | "CREDITO" | "DEBITO" | "DINHEIRO";

// Taxas da maquininha: crédito à vista 2,99%, parcelado 3,99%, débito 1,99%.
export function feeRate(method: ChargeMethod, installments: number): number {
  if (method === "CREDITO") return installments > 1 ? 0.0399 : 0.0299;
  return method === "DEBITO" ? 0.0199 : 0;
}

// Tudo em centavos inteiros: nenhuma soma de ponto flutuante em dinheiro.
export function chargeBreakdown(grossCents: number, method: ChargeMethod, installments: number): { feeCents: number; netCents: number } {
  const feeCents = Math.round(grossCents * feeRate(method, installments));
  return { feeCents, netCents: grossCents - feeCents };
}

export function commissionAmount(grossCents: number, commissionRate: number): number {
  return Math.round(grossCents * commissionRate) / 100;
}

// Pagamento PENDENTE sem confirmação da equipe expira e libera a comanda.
export const PENDING_TTL_MS = 60 * 60 * 1000;
