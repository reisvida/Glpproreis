import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  assertCents,
  assertNonEmptyString,
  db,
  FieldValue,
  requireCaller,
  requireRoles,
  writeAudit,
} from "./lib";

// REIS GÁS PRO — Configuração de taxas de cartão/maquininha.
// Padrão confirmado pelo Diego: R$ 5,00 fixos (500 centavos) por pagamento
// no cartão (débito/crédito). Editável pelo OWNER/MANAGER em Configurações.
// A alteração vale SÓ para as vendas novas: a taxa aplicada é congelada em
// cada pagamento (payments.feeCents) no momento da venda e nunca é
// recalculada. Vendas antigas não mudam.

export const DEFAULT_CARD_FEE_CENTS = 500;

export const setPaymentFee = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER"]);
  const data = request.data as {
    method?: string;
    brand?: string | null;
    installments?: number | null;
    feePercent?: number;
    feeFixedCents?: number;
    active?: boolean;
  };
  const method = assertNonEmptyString(data.method, "method");
  if (!["CASH", "PIX", "DEBIT", "CREDIT", "TRANSFER", "OTHER"].includes(method)) {
    throw new HttpsError("invalid-argument", "Forma de pagamento inválida.");
  }
  const feePercent = data.feePercent ?? 0;
  if (typeof feePercent !== "number" || feePercent < 0 || feePercent > 100) {
    throw new HttpsError("invalid-argument", "feePercent deve estar entre 0 e 100.");
  }
  const feeFixedCents = assertCents(data.feeFixedCents ?? 0, "feeFixedCents");
  const brand = data.brand ?? null;
  const installments = data.installments ?? null;
  const active = data.active ?? true;

  const docId = `${caller.companyId}_${method}_${brand ?? "ANY"}_${installments ?? 0}`;
  const ref = db.collection("payment_fees").doc(docId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const oldData = snap.exists ? (snap.data() as Record<string, unknown>) : null;
    tx.set(
      ref,
      {
        companyId: caller.companyId,
        method,
        brand,
        installments,
        feePercent,
        feeFixedCents,
        active,
        updatedAt: FieldValue.serverTimestamp(),
        createdAt: snap.exists
          ? (snap.data()?.createdAt ?? FieldValue.serverTimestamp())
          : FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: snap.exists ? "UPDATE" : "INSERT",
      tableName: "payment_fees",
      recordId: docId,
      oldData,
      newData: { method, brand, installments, feePercent, feeFixedCents, active },
      reason: "Alteração da taxa de cartão — vale só para vendas novas",
    });
  });

  return { method, brand, installments, feePercent, feeFixedCents, active };
});
