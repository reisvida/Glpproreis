import * as admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";

// REIS GÁS PRO — Cloud Functions: utilidades compartilhadas.
// Dinheiro: inteiro em centavos. Nunca float para dinheiro.
// Papéis: Custom Claims (role, companyId, branchId), definidas SÓ no backend.

if (admin.apps.length === 0) {
  admin.initializeApp();
}

export const db = admin.firestore();
export const FieldValue = admin.firestore.FieldValue;
export const Timestamp = admin.firestore.Timestamp;

export type Role =
  | "OWNER"
  | "MANAGER"
  | "CASHIER"
  | "STOCK"
  | "SALESPERSON"
  | "DRIVER";

export interface Caller {
  uid: string;
  role: Role;
  companyId: string;
  branchId: string | null;
}

/** Valida autenticação + Claims e devolve o contexto do chamador. */
export function requireCaller(context: {
  auth?: { uid: string; token?: Record<string, unknown> };
}): Caller {
  if (!context.auth) {
    throw new HttpsError("unauthenticated", "É preciso estar autenticado.");
  }
  const token = context.auth.token ?? {};
  const role = token.role as Role | undefined;
  const companyId = token.companyId as string | undefined;
  if (!role || !companyId) {
    throw new HttpsError(
      "permission-denied",
      "Usuário sem perfil (papel/empresa) definido pelo administrador.",
    );
  }
  return {
    uid: context.auth.uid,
    role,
    companyId,
    branchId: (token.branchId as string | undefined) ?? null,
  };
}

export function requireRoles(caller: Caller, allowed: Role[]): void {
  if (!allowed.includes(caller.role)) {
    throw new HttpsError(
      "permission-denied",
      `Perfil ${caller.role} não tem permissão para esta operação.`,
    );
  }
}

/** Dinheiro em centavos: inteiro, >= 0 (ou > 0 quando exigido). */
export function assertCents(value: unknown, field: string, positive = false): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new HttpsError("invalid-argument", `${field} deve ser um valor inteiro em centavos.`);
  }
  if (positive ? value <= 0 : value < 0) {
    throw new HttpsError("invalid-argument", `${field} deve ser maior que zero.`);
  }
  return value;
}

export function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new HttpsError("invalid-argument", `${field} é obrigatório.`);
  }
  return value.trim();
}

/** Grava um registro de auditoria dentro da transação recebida. */
export function writeAudit(
  tx: FirebaseFirestore.Transaction,
  entry: {
    companyId: string;
    userId: string;
    operation: "INSERT" | "UPDATE" | "DELETE";
    tableName: string;
    recordId: string;
    oldData?: Record<string, unknown> | null;
    newData?: Record<string, unknown> | null;
    reason?: string;
  },
): void {
  const ref = db.collection("audit_logs").doc();
  tx.set(ref, {
    ...entry,
    oldData: entry.oldData ?? null,
    newData: entry.newData ?? null,
    reason: entry.reason ?? null,
    createdAt: FieldValue.serverTimestamp(),
  });
}

export function now(): FirebaseFirestore.FieldValue {
  return FieldValue.serverTimestamp();
}
