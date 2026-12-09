import { describe, expect, it } from "vitest";
import { computeOrderPreview } from "./orderMath";
import { computeSaleProfit, resolveFeePreview } from "./fees";

// Exemplo do Diego: custo R$ 90, venda R$ 105, taxa do cartão R$ 5
// -> lucro bruto R$ 15, lucro líquido R$ 10. A taxa sempre subtrai.
describe("regra financeira do Diego", () => {
  it("custo 90, venda 105, taxa 5 = líquido 10", () => {
    const preview = computeOrderPreview({
      items: [
        {
          productId: "p13",
          quantity: 1,
          unitPriceCents: 10500,
          unitCostCents: 9000,
          discountCents: 0,
        },
      ],
      discountCents: 0,
      deliveryFeeCents: 0,
      payments: [{ method: "CREDIT", amountCents: 10500 }],
    });
    expect(preview.subtotalCents).toBe(10500);
    expect(preview.totalCents).toBe(10500);
    expect(preview.costCents).toBe(9000);
    expect(preview.grossProfitCents).toBe(1500);
    expect(preview.cardFeesCents).toBe(500);
    expect(preview.netProfitCents).toBe(1000);
    expect(preview.balanced).toBe(true);
  });

  it("pagamento dividido soma o total e a taxa só incide no cartão", () => {
    const preview = computeOrderPreview({
      items: [
        {
          productId: "p13",
          quantity: 1,
          unitPriceCents: 10500,
          unitCostCents: 9000,
          discountCents: 0,
        },
      ],
      discountCents: 0,
      deliveryFeeCents: 0,
      payments: [
        { method: "CREDIT", amountCents: 5500 },
        { method: "CASH", amountCents: 5000 },
      ],
    });
    // Só o pagamento no cartão paga a taxa de R$ 5,00.
    expect(preview.cardFeesCents).toBe(500);
    expect(preview.netProfitCents).toBe(1000);
    expect(preview.balanced).toBe(true);
  });

  it("pagamento que não soma o total não fecha", () => {
    const preview = computeOrderPreview({
      items: [
        {
          productId: "p13",
          quantity: 1,
          unitPriceCents: 10500,
          unitCostCents: 9000,
          discountCents: 0,
        },
      ],
      discountCents: 0,
      deliveryFeeCents: 0,
      payments: [{ method: "PIX", amountCents: 10000 }],
    });
    expect(preview.balanced).toBe(false);
    expect(preview.cardFeesCents).toBe(0);
  });

  it("computeSaleProfit bate com a pré-visualização", () => {
    expect(
      computeSaleProfit({
        subtotalCents: 10500,
        discountCents: 0,
        deliveryFeeCents: 0,
        costCents: 9000,
        cardFeesCents: 500,
      }),
    ).toEqual({ grossProfitCents: 1500, netProfitCents: 1000 });
  });

  it("taxa padrão de R$ 5,00 no cartão, zero no Pix", () => {
    expect(resolveFeePreview("CREDIT", 10500, null).feeCents).toBe(500);
    expect(resolveFeePreview("PIX", 10500, null).feeCents).toBe(0);
  });
});
