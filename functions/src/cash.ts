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

// REIS GÁS PRO — Caixa.
// Abertura e fechamento em transação. Caixa fechado não recebe
// movimentações comuns (o cheque acontece aqui e nas regras de escrita
// via Functions; o cliente não grava cash_movements em caixa fechado
// porque a Function valida o status antes de gravar).

export const openCashRegister = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "CASHIER"]);
  const data = request.data as { branchId?: string; openingBalanceCents?: number };
  const branchId = assertNonEmptyString(data.branchId ?? caller.branchId, "branchId");
  const openingBalanceCents = assertCents(
    data.openingBalanceCents ?? 0,
    "openingBalanceCents",
  );

  const registerRef = db.collection("cash_registers").doc();
  await db.runTransaction(async (tx) => {
    const open = await tx.get(
      db
        .collection("cash_registers")
        .where("companyId", "==", caller.companyId)
        .where("branchId", "==", branchId)
        .where("status", "==", "OPEN")
        .limit(1),
    );
    if (!open.empty) {
      throw new HttpsError("failed-precondition", "Já existe um caixa aberto nesta unidade.");
    }
    tx.set(registerRef, {
      companyId: caller.companyId,
      branchId,
      openedBy: caller.uid,
      closedBy: null,
      status: "OPEN",
      openingBalanceCents,
      closingBalanceCents: null,
      expectedBalanceCents: null,
      differenceCents: null,
      openedAt: FieldValue.serverTimestamp(),
      closedAt: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "INSERT",
      tableName: "cash_registers",
      recordId: registerRef.id,
      newData: { status: "OPEN", openingBalanceCents },
      reason: "Abertura de caixa",
    });
  });
  return { registerId: registerRef.id, status: "OPEN" };
});

export const closeCashRegister = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "CASHIER"]);
  const data = request.data as { registerId?: string; closingBalanceCents?: number };
  const registerId = assertNonEmptyString(data.registerId, "registerId");
  const closingBalanceCents = assertCents(
    data.closingBalanceCents,
    "closingBalanceCents",
  );

  const result = await db.runTransaction(async (tx) => {
    const registerRef = db.collection("cash_registers").doc(registerId);
    const snap = await tx.get(registerRef);
    if (!snap.exists) {
      throw new HttpsError("not-found", "Caixa não encontrado.");
    }
    const register = snap.data() as FirebaseFirestore.DocumentData;
    if (register.companyId !== caller.companyId) {
      throw new HttpsError("permission-denied", "Caixa de outra empresa.");
    }
    if (register.status !== "OPEN") {
      throw new HttpsError("failed-precondition", "Este caixa já está fechado.");
    }
    const movements = await tx.get(
      db.collection("cash_movements").where("cashRegisterId", "==", registerId),
    );
    let expected = register.openingBalanceCents as number;
    for (const doc of movements.docs) {
      const movement = doc.data();
      const amount = movement.amountCents as number;
      expected +=
        movement.kind === "IN" || movement.kind === "REINFORCEMENT" ? amount : -amount;
    }
    const differenceCents = closingBalanceCents - expected;
    tx.update(registerRef, {
      status: "CLOSED",
      closedBy: caller.uid,
      closingBalanceCents,
      expectedBalanceCents: expected,
      differenceCents,
      closedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "UPDATE",
      tableName: "cash_registers",
      recordId: registerId,
      oldData: { status: "OPEN" },
      newData: { status: "CLOSED", closingBalanceCents, expectedBalanceCents: expected, differenceCents },
      reason: "Fechamento de caixa",
    });
    return { expectedBalanceCents: expected, differenceCents };
  });
  return { registerId, status: "CLOSED", ...result };
});
