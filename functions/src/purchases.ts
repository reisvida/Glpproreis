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

// REIS GÁS PRO — Compras: criação e recebimento.
// createPurchase cria o pedido de compra e os itens numa única transação,
// validando fornecedor e produtos da empresa. O pedido de compra, sozinho,
// não mexe em estoque nem em custo — só o recebimento confirmado (abaixo)
// atualiza estoque e custo de aquisição.
// Método de custo: último custo de aquisição (o costPriceCents do produto
// passa a ser o custo unitário do recebimento, e o histórico fica em
// product_prices). A venda congela esse custo no item (sale_items.unitCostCents).

export const createPurchase = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "STOCK"]);
  const data = request.data as {
    branchId?: string;
    supplierId?: string;
    entryInvoiceNumber?: string | null;
    items?: { productId: string; quantity: number; unitCostCents: number }[];
  };
  const branchId = assertNonEmptyString(data.branchId ?? caller.branchId, "branchId");
  const supplierId = assertNonEmptyString(data.supplierId, "supplierId");
  const items = data.items ?? [];
  if (items.length === 0) {
    throw new HttpsError("invalid-argument", "A compra precisa de ao menos um item.");
  }
  for (const item of items) {
    assertNonEmptyString(item.productId, "items[].productId");
    if (typeof item.quantity !== "number" || item.quantity <= 0) {
      throw new HttpsError("invalid-argument", "items[].quantity deve ser maior que zero.");
    }
    assertCents(item.unitCostCents, "items[].unitCostCents");
  }

  const purchaseRef = db.collection("purchases").doc();
  const totalCents = items.reduce(
    (sum, item) => sum + Math.round(item.quantity * item.unitCostCents),
    0,
  );
  await db.runTransaction(async (tx) => {
    const supplierSnap = await tx.get(db.collection("suppliers").doc(supplierId));
    if (!supplierSnap.exists) {
      throw new HttpsError("not-found", "Fornecedor não encontrado.");
    }
    const supplier = supplierSnap.data() as FirebaseFirestore.DocumentData;
    if (supplier.companyId !== caller.companyId) {
      throw new HttpsError("permission-denied", "Fornecedor de outra empresa.");
    }
    for (const item of items) {
      const productSnap = await tx.get(db.collection("products").doc(item.productId));
      if (!productSnap.exists) {
        throw new HttpsError("not-found", `Produto ${item.productId} não encontrado.`);
      }
      const product = productSnap.data() as FirebaseFirestore.DocumentData;
      if (product.companyId !== caller.companyId) {
        throw new HttpsError("permission-denied", "Produto de outra empresa.");
      }
    }
    tx.set(purchaseRef, {
      companyId: caller.companyId,
      branchId,
      supplierId,
      status: "ORDERED",
      totalCents,
      entryInvoiceNumber: data.entryInvoiceNumber ?? null,
      receivedAt: null,
      createdBy: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    for (const item of items) {
      const itemRef = db.collection("purchase_items").doc();
      tx.set(itemRef, {
        purchaseId: purchaseRef.id,
        companyId: caller.companyId,
        productId: item.productId,
        quantity: item.quantity,
        unitCostCents: item.unitCostCents,
        totalCents: Math.round(item.quantity * item.unitCostCents),
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "INSERT",
      tableName: "purchases",
      recordId: purchaseRef.id,
      newData: { supplierId, totalCents, status: "ORDERED" },
      reason: "Pedido de compra criado",
    });
  });

  return { purchaseId: purchaseRef.id, totalCents, status: "ORDERED" };
});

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
