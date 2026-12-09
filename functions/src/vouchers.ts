import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  assertNonEmptyString,
  db,
  FieldValue,
  requireCaller,
  requireRoles,
  writeAudit,
} from "./lib";

// REIS GÁS PRO — Vale Gás (Fases 3/4).
// A emissão do vale é feita pelo cliente (regras permitem a
// OWNER/MANAGER/CASHIER/SALESPERSON). O RESGATE só acontece aqui, na
// transação: o vale precisa estar ISSUED e dentro da validade; depois do
// resgate ele fica REDEEMED e vinculado à venda. Vale resgatado é uma
// obrigação cumprida — nunca volta a ISSUED e nunca é apagado.

export const redeemVoucher = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "CASHIER", "SALESPERSON"]);
  const data = request.data as { code?: string; saleId?: string };
  const code = assertNonEmptyString(data.code, "code").toUpperCase();
  const saleId = assertNonEmptyString(data.saleId, "saleId");

  const result = await db.runTransaction(async (tx) => {
    const found = await tx.get(
      db
        .collection("gas_vouchers")
        .where("companyId", "==", caller.companyId)
        .where("code", "==", code)
        .limit(1),
    );
    if (found.empty) {
      throw new HttpsError("not-found", `Vale ${code} não encontrado.`);
    }
    const voucherDoc = found.docs[0];
    const voucher = voucherDoc.data();
    if (voucher.status !== "ISSUED") {
      throw new HttpsError(
        "failed-precondition",
        `Vale ${code} não pode ser resgatado (status atual: ${voucher.status}).`,
      );
    }
    if (voucher.expiresAt) {
      const expires = (voucher.expiresAt as FirebaseFirestore.Timestamp).toDate();
      if (expires.getTime() < Date.now()) {
        throw new HttpsError("failed-precondition", `Vale ${code} expirado.`);
      }
    }
    const saleSnap = await tx.get(db.collection("sales").doc(saleId));
    if (!saleSnap.exists) {
      throw new HttpsError("not-found", "Pedido não encontrado para vincular o vale.");
    }
    const sale = saleSnap.data() as FirebaseFirestore.DocumentData;
    if (sale.companyId !== caller.companyId) {
      throw new HttpsError("permission-denied", "Pedido de outra empresa.");
    }
    tx.update(voucherDoc.ref, {
      status: "REDEEMED",
      redeemedAt: FieldValue.serverTimestamp(),
      redeemedSaleId: saleId,
      updatedAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "UPDATE",
      tableName: "gas_vouchers",
      recordId: voucherDoc.id,
      oldData: { status: "ISSUED" },
      newData: { status: "REDEEMED", redeemedSaleId: saleId },
      reason: `Resgate do vale ${code} no pedido ${sale.saleNumber ?? saleId}`,
    });
    return {
      voucherId: voucherDoc.id,
      code,
      customerId: voucher.customerId as string,
      productId: voucher.productId as string,
      quantity: voucher.quantity as number,
    };
  });

  return { ...result, status: "REDEEMED" };
});
