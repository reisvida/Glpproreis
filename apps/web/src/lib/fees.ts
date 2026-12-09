// Taxas de cartão/maquininha — REIS GÁS PRO.
// Padrão confirmado pelo Diego: R$ 5,00 fixos (500 centavos) por pagamento
// no cartão (débito/crédito). Editável em Configurações (só OWNER/MANAGER).
// A alteração vale só para as vendas novas: a taxa aplicada é congelada
// em cada pagamento e vendas antigas nunca são recalculadas.

export const DEFAULT_CARD_FEE_CENTS = 500;

export type PaymentMethod =
  | "CASH"
  | "PIX"
  | "DEBIT"
  | "CREDIT"
  | "TRANSFER"
  | "OTHER";

export interface FeeConfig {
  method: PaymentMethod;
  brand: string | null;
  installments: number | null;
  feePercent: number;
  feeFixedCents: number;
  active: boolean;
}

export interface FeeApplied {
  feePercent: number;
  feeFixedCents: number;
  feeCents: number;
  feeSource: "CONFIG" | "OVERRIDE" | "DEFAULT" | "NONE";
  netAmountCents: number;
}

/**
 * Resolve a taxa de um pagamento, na mesma ordem da Cloud Function:
 * (1) taxa explícita; (2) configuração vigente; (3) padrão R$ 5,00 no cartão.
 * Usado só para pré-visualizar na tela — o valor que vale é o calculado
 * e congelado pela Cloud Function no momento da venda.
 */
export function resolveFeePreview(
  method: PaymentMethod,
  amountCents: number,
  config: FeeConfig | null,
  override?: { feePercent?: number; feeFixedCents?: number },
): FeeApplied {
  let feePercent = 0;
  let feeFixedCents = 0;
  let feeSource: FeeApplied["feeSource"] = "NONE";
  if (override && (override.feePercent !== undefined || override.feeFixedCents !== undefined)) {
    feePercent = override.feePercent ?? 0;
    feeFixedCents = override.feeFixedCents ?? 0;
    feeSource = "OVERRIDE";
  } else if (config && config.active) {
    feePercent = config.feePercent;
    feeFixedCents = config.feeFixedCents;
    feeSource = "CONFIG";
  } else if (method === "DEBIT" || method === "CREDIT") {
    feeFixedCents = DEFAULT_CARD_FEE_CENTS;
    feeSource = "DEFAULT";
  }
  const feeCents = Math.round((amountCents * feePercent) / 100) + feeFixedCents;
  return { feePercent, feeFixedCents, feeCents, feeSource, netAmountCents: amountCents - feeCents };
}

/** Exemplo do Diego: custo 9000, venda 10500, taxa 500 -> líquido 1000. */
export function computeSaleProfit(input: {
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  costCents: number;
  cardFeesCents: number;
}): { grossProfitCents: number; netProfitCents: number } {
  const grossProfitCents = input.subtotalCents - input.discountCents - input.costCents;
  const netProfitCents =
    grossProfitCents + input.deliveryFeeCents - input.cardFeesCents;
  return { grossProfitCents, netProfitCents };
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Dinheiro",
  PIX: "Pix",
  DEBIT: "Débito",
  CREDIT: "Crédito",
  TRANSFER: "Transferência",
  OTHER: "Outro",
};
