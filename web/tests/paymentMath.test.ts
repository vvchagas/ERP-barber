import assert from "node:assert/strict";
import { test } from "node:test";
import { chargeBreakdown, commissionAmount, feeRate } from "../server/utils/paymentMath";

test("taxa por forma de pagamento", () => {
  assert.equal(feeRate("PIX", 1), 0);
  assert.equal(feeRate("DINHEIRO", 1), 0);
  assert.equal(feeRate("DEBITO", 1), 0.0199);
  assert.equal(feeRate("CREDITO", 1), 0.0299);
  assert.equal(feeRate("CREDITO", 3), 0.0399);
});

test("bruto, taxa e líquido fecham em centavos", () => {
  // R$ 70,00 no crédito à vista: taxa 2,99% = R$ 2,09 (arredondado), líquido R$ 67,91.
  assert.deepEqual(chargeBreakdown(7000, "CREDITO", 1), { feeCents: 209, netCents: 6791 });
  for (const cents of [1, 99, 3333, 7000, 10001]) {
    const { feeCents, netCents } = chargeBreakdown(cents, "CREDITO", 6);
    assert.equal(feeCents + netCents, cents);
    assert.ok(Number.isInteger(feeCents) && Number.isInteger(netCents));
  }
});

test("comissão em reais a partir de centavos", () => {
  assert.equal(commissionAmount(7000, 0.4), 28);
  assert.equal(commissionAmount(3333, 0.4), 13.33);
});
