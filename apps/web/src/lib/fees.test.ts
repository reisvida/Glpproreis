import { describe, expect, it } from "vitest";
import { computeSaleProfit, DEFAULT_CARD_FEE_CENTS, resolveFeePreview } from "./fees";

describe("taxa do cartão", () => {
  it("padrão é R$ 5,00 fixos por pagamento no cartão", () => {
    expect(DEFAULT_CARD_FEE_CENTS).toBe(500);
  });

  it("cartão sem configuração usa o padrão de R$ 5,00", () => {
    const fee = resolveFeePreview("CREDIT", 10500, null);
    expect(fee.feeCents).toBe(500);
    expect(fee.feeSource).toBe("DEFAULT");
    expect(fee.netAmountCents).toBe(10000);
  });

  it("dinheiro não tem taxa", () => {
    const fee = resolveFeePreview("CASH", 10500, null);
    expect(fee.feeCents).toBe(0);
    expect(fee.netAmountCents).toBe(10500);
  });

  it("configuração vigente vale sobre o padrão", () => {
    const fee = resolveFeePreview("CREDIT", 20000, {
      method: "CREDIT",
      brand: null,
      installments: null,
      feePercent: 2,
      feeFixedCents: 100,
      active: true,
    });
    expect(fee.feeCents).toBe(500); // 2% de 20000 = 400 + 100 fixos
    expect(fee.feeSource).toBe("CONFIG");
  });
});

describe("lucro da venda — exemplo do Diego", () => {
  it("custo 90, venda 105, taxa 5 = lucro líquido 10", () => {
    const { grossProfitCents, netProfitCents } = computeSaleProfit({
      subtotalCents: 10500,
      discountCents: 0,
      deliveryFeeCents: 0,
      costCents: 9000,
      cardFeesCents: 500,
    });
    expect(grossProfitCents).toBe(1500);
    expect(netProfitCents).toBe(1000);
  });

  it("a taxa subtrai, nunca soma", () => {
    const { netProfitCents } = computeSaleProfit({
      subtotalCents: 10500,
      discountCents: 0,
      deliveryFeeCents: 0,
      costCents: 9000,
      cardFeesCents: 500,
    });
    // Errado seria 1500 + 500 = 2000 (ou 1900 com arredondamento do exemplo).
    expect(netProfitCents).toBeLessThan(1500);
    expect(netProfitCents).toBe(1000);
  });
});
