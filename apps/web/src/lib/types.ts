export type Role =
  | "OWNER"
  | "MANAGER"
  | "CASHIER"
  | "STOCK"
  | "SALESPERSON"
  | "DRIVER";

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Proprietário",
  MANAGER: "Gerente",
  CASHIER: "Caixa",
  STOCK: "Estoque",
  SALESPERSON: "Vendedor",
  DRIVER: "Entregador",
};

export interface Profile {
  id: string;
  companyId: string;
  branchId: string | null;
  fullName: string;
  role: Role;
  active: boolean;
}

export interface Sale {
  id: string;
  saleNumber: string;
  customerId: string | null;
  channel: "IN_STORE" | "DELIVERY" | "WHATSAPP";
  status: "DRAFT" | "CONFIRMED" | "CANCELLED" | "REFUNDED";
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  costCents: number;
  grossProfitCents: number;
  cardFeesCents: number;
  netProfitCents: number;
  createdAt: { toDate: () => Date } | null;
}

export interface Payment {
  id: string;
  saleId: string;
  method: string;
  amountCents: number;
  feePercent: number;
  feeFixedCents: number;
  feeCents: number;
  feeSource: string;
  netAmountCents: number;
  brand: string | null;
  installments: number;
}

export interface Customer {
  id: string;
  name: string;
  tradeName: string | null;
  kind: "RESIDENTIAL" | "COMMERCIAL";
  personType: "PF" | "PJ";
  phone: string | null;
  email: string | null;
}
