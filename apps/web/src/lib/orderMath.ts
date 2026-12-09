// Cálculo do pedido — pré-visualização na tela (Fase 3).
// O valor que vale é o calculado e congelado pela Cloud Function
// createOrder no momento da venda. Taxas sempre subtraem, nunca somam.
// Exemplo do Diego: custo 9000, venda 10500, taxa 500 -> líquido 1000.

export interface OrderLinePreview {
  productId: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number;
  discountCents: number;
}

export interface OrderPaymentPreview {
  method: string;
  amountCents: number;
  feeFixedCents?: number;
  feePercent?: number;
}

export function computeOrderPreview(input: {
  items: OrderLinePreview[];
  discountCents: number;
  deliveryFeeCents: number;
  payments: OrderPaymentPreview[];
}): {
  subtotalCents: number;
  totalCents: number;
  costCents: number;
  grossProfitCents: number;
  cardFeesCents: number;
  netProfitCents: number;
  paidCents: number;
  balanced: boolean;
} {
  const subtotalCents = input.items.reduce(
    (sum, item) =>
      sum +
      Math.round(item.quantity * item.unitPriceCents) -
      (item.discountCents ?? 0),
    0,
  );
  const totalCents = subtotalCents - input.discountCents + input.deliveryFeeCents;
  const costCents = input.items.reduce(
    (sum, item) => sum + Math.round(item.quantity * item.unitCostCents),
    0,
  );
  const grossProfitCents = subtotalCents - input.discountCents - costCents;
  const cardFeesCents = input.payments.reduce((sum, payment) => {
    if (payment.method !== "DEBIT" && payment.method !== "CREDIT") return sum;
    const fixed = payment.feeFixedCents ?? 500; // padrão R$ 5,00
    const percent = payment.feePercent ?? 0;
    return sum + Math.round((payment.amountCents * percent) / 100) + fixed;
  }, 0);
  const netProfitCents = grossProfitCents + input.deliveryFeeCents - cardFeesCents;
  const paidCents = input.payments.reduce((sum, p) => sum + p.amountCents, 0);
  return {
    subtotalCents,
    totalCents,
    costCents,
    grossProfitCents,
    cardFeesCents,
    netProfitCents,
    paidCents,
    balanced: paidCents === totalCents,
  };
}
