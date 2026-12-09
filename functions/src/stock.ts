import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  assertNonEmptyString,
  db,
  FieldValue,
  now,
  requireCaller,
  requireRoles,
  writeAudit,
} from "./lib";

// REIS GÁS PRO — Estoque.
// applyStockMovement é o ÚNICO caminho para mudar stock_balances: a mesma
// transação grava a movimentação em stock_movements e ajusta o saldo.
// O cliente não escreve em stock_balances (regras negam).

const BALANCE_FIELDS = [
  "fullQty",
  "emptyQty",
  "damagedQty",
  "maintenanceQty",
  "withCustomersQty",
  "withSuppliersQty",
  "ownQty",
  "thirdPartyQty",
] as const;

type BalanceField = (typeof BALANCE_FIELDS)[number];

export const applyStockMovement = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "STOCK"]);
  const data = request.data as {
    branchId?: string;
    productId?: string;
    movementType?: string;
    quantity?: number;
    balanceField?: string;
    direction?: "IN" | "OUT";
    origin?: string;
    destination?: string;
    justification?: string;
    referenceType?: string;
    referenceId?: string;
  };
  const branchId = assertNonEmptyString(data.branchId ?? caller.branchId, "branchId");
  const productId = assertNonEmptyString(data.productId, "productId");
  const movementType = assertNonEmptyString(data.movementType, "movementType");
  const balanceField = assertNonEmptyString(
    data.balanceField ?? "fullQty",
    "balanceField",
  ) as BalanceField;
  if (!BALANCE_FIELDS.includes(balanceField)) {
    throw new HttpsError("invalid-argument", "balanceField inválido.");
  }
  if (typeof data.quantity !== "number" || data.quantity <= 0) {
    throw new HttpsError("invalid-argument", "quantity deve ser maior que zero.");
  }
  const quantity = data.quantity;
  if (data.direction !== "IN" && data.direction !== "OUT") {
    throw new HttpsError("invalid-argument", "direction deve ser IN ou OUT.");
  }

  await db.runTransaction(async (tx) => {
    const balanceId = `${caller.companyId}_${branchId}_${productId}`;
    const balanceRef = db.collection("stock_balances").doc(balanceId);
    const balanceSnap = await tx.get(balanceRef);
    const current = (balanceSnap.data()?.[balanceField] as number | undefined) ?? 0;
    const next =
      data.direction === "IN" ? current + quantity : current - quantity;
    if (next < 0) {
      throw new HttpsError(
        "failed-precondition",
        `Saldo insuficiente em ${balanceField} (atual: ${current}).`,
      );
    }
    if (!balanceSnap.exists) {
      tx.set(balanceRef, {
        companyId: caller.companyId,
        branchId,
        productId,
        fullQty: 0,
        emptyQty: 0,
        damagedQty: 0,
        maintenanceQty: 0,
        withCustomersQty: 0,
        withSuppliersQty: 0,
        ownQty: 0,
        thirdPartyQty: 0,
        [balanceField]: next,
        updatedAt: now(),
      });
    } else {
      tx.update(balanceRef, { [balanceField]: next, updatedAt: now() });
    }
    const movementRef = db.collection("stock_movements").doc();
    tx.set(movementRef, {
      companyId: caller.companyId,
      branchId,
      productId,
      movementType,
      quantity: quantity,
      balanceField,
      direction: data.direction,
      origin: data.origin ?? null,
      destination: data.destination ?? null,
      justification: data.justification ?? null,
      referenceType: data.referenceType ?? null,
      referenceId: data.referenceId ?? null,
      userId: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "INSERT",
      tableName: "stock_movements",
      recordId: movementRef.id,
      newData: { productId, movementType, quantity, direction: data.direction },
      reason: data.justification ?? undefined,
    });
  });

  return { ok: true };
});
