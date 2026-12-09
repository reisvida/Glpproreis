import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  assertCents,
  assertNonEmptyString,
  db,
  FieldValue,
  now,
  requireCaller,
  requireRoles,
  writeAudit,
} from "./lib";

// REIS GÁS PRO — Compras: recebimento.
// Só o recebimento confirmado atualiza estoque e custo de aquisição.
// O pedido de compra, sozinho, não mexe em nada.
// Método de custo: último custo de aquisição (o costPriceCents do produto
// passa a ser o custo unitário do recebimento, e o histórico fica em
// product_prices). A venda congela esse custo no item (sale_items.unitCostCents).

export const receivePurchase = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "STOCK"]);
  const data = request.data as {
    purchaseId?: string;
    createPayable?: boolean;
    payableDueDate?: string | null;
  };
  const purchaseId = assertNonEmptyString(data.purchaseId, "purchaseId");

  await db.runTransaction(async (tx) => {
    const purchaseRef = db.collection("purchases").doc(purchaseId);
    const purchaseSnap = await tx.get(purchaseRef);
    if (!purchaseSnap.exists) {
      throw new HttpsError("not-found", "Compra não encontrada.");
    }
    const purchase = purchaseSnap.data() as FirebaseFirestore.DocumentData;
    if (purchase.companyId !== caller.companyId) {
      throw new HttpsError("permission-denied", "Compra de outra empresa.");
    }
    if (purchase.status === "RECEIVED") {
      throw new HttpsError("failed-precondition", "Compra já recebida.");
    }
    if (purchase.status === "CANCELLED") {
      throw new HttpsError("failed-precondition", "Compra cancelada não pode ser recebida.");
    }

    const itemsSnap = await tx.get(
      db.collection("purchase_items").where("purchaseId", "==", purchaseId),
    );
    if (itemsSnap.empty) {
      throw new HttpsError("invalid-argument", "Compra sem itens.");
    }

    let totalCents = 0;
    for (const itemDoc of itemsSnap.docs) {
      const item = itemDoc.data();
      const quantity = item.quantity as number;
      const unitCostCents = assertCents(item.unitCostCents, "purchase_items[].unitCostCents");
      totalCents += Math.round(quantity * unitCostCents);

      // Entrada de estoque.
      const balanceId = `${caller.companyId}_${purchase.branchId}_${item.productId}`;
      const balanceRef = db.collection("stock_balances").doc(balanceId);
      const balanceSnap = await tx.get(balanceRef);
      const current = (balanceSnap.data()?.fullQty as number | undefined) ?? 0;
      if (!balanceSnap.exists) {
        tx.set(balanceRef, {
          companyId: caller.companyId,
          branchId: purchase.branchId,
          productId: item.productId,
          fullQty: quantity,
          emptyQty: 0,
          damagedQty: 0,
          maintenanceQty: 0,
          withCustomersQty: 0,
          withSuppliersQty: 0,
          ownQty: 0,
          thirdPartyQty: 0,
          updatedAt: now(),
        });
      } else {
        tx.update(balanceRef, { fullQty: current + quantity, updatedAt: now() });
      }
      const movementRef = db.collection("stock_movements").doc();
      tx.set(movementRef, {
        companyId: caller.companyId,
        branchId: purchase.branchId,
        productId: item.productId,
        movementType: "PURCHASE_IN",
        quantity,
        balanceField: "fullQty",
        direction: "IN",
        origin: "Fornecedor",
        destination: "Depósito",
        justification: `Recebimento da compra ${purchaseId}`,
        referenceType: "purchase",
        referenceId: purchaseId,
        userId: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });

      // Custo de aquisição atualizado + histórico de preços.
      const productRef = db.collection("products").doc(item.productId as string);
      const productSnap = await tx.get(productRef);
      const oldSalePrice = (productSnap.data()?.salePriceCents as number | undefined) ?? 0;
      tx.update(productRef, {
        costPriceCents: unitCostCents,
        updatedAt: FieldValue.serverTimestamp(),
      });
      const priceRef = db.collection("product_prices").doc();
      tx.set(priceRef, {
        productId: item.productId,
        companyId: caller.companyId,
        costPriceCents: unitCostCents,
        salePriceCents: oldSalePrice,
        effectiveFrom: FieldValue.serverTimestamp(),
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    // Obrigação financeira (contas a pagar), quando aplicável.
    if (data.createPayable) {
      const expenseRef = db.collection("expenses").doc();
      tx.set(expenseRef, {
        companyId: caller.companyId,
        branchId: purchase.branchId,
        supplierId: purchase.supplierId,
        description: `Compra ${purchaseId} — ${purchase.entryInvoiceNumber ?? "sem nota"}`,
        category: "Fornecedores",
        amountCents: totalCents,
        dueDate: data.payableDueDate
          ? new Date(data.payableDueDate)
          : null,
        paidAt: null,
        status: "PENDING",
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    tx.update(purchaseRef, {
      status: "RECEIVED",
      totalCents,
      receivedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "UPDATE",
      tableName: "purchases",
      recordId: purchaseId,
      oldData: { status: purchase.status },
      newData: { status: "RECEIVED", totalCents },
      reason: "Recebimento de compra confirmado",
    });
  });

  return { purchaseId, status: "RECEIVED" };
});
