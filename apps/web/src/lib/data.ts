// REIS GÁS PRO — utilidades compartilhadas do frontend (Fases 2–5).
// Leitura/escrita direta no Firestore só onde as regras permitem; toda
// operação crítica (venda, estoque, caixa, recebimento) passa por Cloud
// Function transacional. Dinheiro sempre em centavos (inteiro).

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
  type DocumentData,
  type QueryConstraint,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { getDb, getFirebaseApp } from "./firebaseClient";

/** Chama uma Cloud Function (onCall) e devolve o dado de retorno. */
export async function callFn<T = unknown>(
  name: string,
  data: Record<string, unknown>,
): Promise<T> {
  const fn = httpsCallable(getFunctions(getFirebaseApp()), name);
  const result = await fn(data);
  return result.data as T;
}

export interface Doc extends DocumentData {
  id: string;
}

export function toDoc(doc: { id: string; data: () => DocumentData }): Doc {
  return { id: doc.id, ...(doc.data() as DocumentData) };
}

/** Lista documentos de uma coleção da empresa, com filtros extras. */
export async function listCompanyDocs(
  collectionName: string,
  companyId: string,
  extra: QueryConstraint[] = [],
  max = 200,
): Promise<Doc[]> {
  const q = query(
    collection(getDb(), collectionName),
    where("companyId", "==", companyId),
    orderBy("createdAt", "desc"),
    limit(max),
    ...extra,
  );
  const snap = await getDocs(q);
  return snap.docs.map(toDoc);
}

/** Gera um número de pedido legível e único o bastante para o dia. */
export function nextSaleNumber(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `PED-${stamp}`;
}

/** Normaliza telefone para busca (só dígitos). */
export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export interface ProductDoc extends Doc {
  name: string;
  sku: string;
  barcode?: string | null;
  category: string;
  unit: string;
  costPriceCents: number;
  salePriceCents: number;
  minStock: number;
  cylinderControlled: boolean;
  active: boolean;
}

export interface CustomerDoc extends Doc {
  name: string;
  tradeName?: string | null;
  kind: "RESIDENTIAL" | "COMMERCIAL";
  personType: "PF" | "PJ";
  phone?: string | null;
  email?: string | null;
  active: boolean;
}

export interface StockBalanceDoc extends Doc {
  branchId: string;
  productId: string;
  fullQty: number;
  emptyQty: number;
  damagedQty: number;
  maintenanceQty: number;
  withCustomersQty: number;
  withSuppliersQty: number;
  ownQty: number;
  thirdPartyQty: number;
}

export const CYLINDER_STATUS_LABELS: Record<string, string> = {
  FULL: "Cheio",
  EMPTY: "Vazio",
  DAMAGED: "Danificado",
  MAINTENANCE: "Em manutenção",
  WITH_CUSTOMER: "Com cliente",
  WITH_SUPPLIER: "Com fornecedor",
  OWN: "Próprio",
  THIRD_PARTY: "De terceiros",
};

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  WAITING: "Aguardando",
  PICKING: "Em separação",
  READY: "Pronto",
  OUT_FOR_DELIVERY: "Saiu para entrega",
  EN_ROUTE: "Em rota",
  DELIVERED: "Entregue",
  FAILED_ATTEMPT: "Tentativa sem sucesso",
  CANCELLED: "Cancelado",
};

/** Próximos status permitidos a partir de cada status de entrega. */
export const DELIVERY_NEXT: Record<string, string[]> = {
  WAITING: ["PICKING", "CANCELLED"],
  PICKING: ["READY", "CANCELLED"],
  READY: ["OUT_FOR_DELIVERY", "CANCELLED"],
  OUT_FOR_DELIVERY: ["EN_ROUTE", "FAILED_ATTEMPT", "CANCELLED"],
  EN_ROUTE: ["DELIVERED", "FAILED_ATTEMPT"],
  FAILED_ATTEMPT: ["OUT_FOR_DELIVERY", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};
