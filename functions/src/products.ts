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

// REIS GÁS PRO — Produtos (Fase 2).
// createProduct garante SKU único por empresa e grava o primeiro registro
// no histórico de preços (product_prices). O preço vigente é o registro
// mais recente; preço nunca é reescrito, só registrado de novo.
// Ativação/desativação do produto é feita pelo cliente (regras permitem
// a OWNER/MANAGER/STOCK); exclusão não existe — produto inativo, não apagado.

export const createProduct = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "STOCK"]);
  const data = request.data as {
    name?: string;
    sku?: string;
    barcode?: string | null;
    category?: string;
    unit?: string;
    costPriceCents?: number;
    salePriceCents?: number;
    minStock?: number;
    cylinderControlled?: boolean;
    branchId?: string;
  };
  const name = assertNonEmptyString(data.name, "name");
  const sku = assertNonEmptyString(data.sku, "sku").toUpperCase();
  const category = assertNonEmptyString(data.category ?? "GLP", "category");
  const unit = assertNonEmptyString(data.unit ?? "un", "unit");
  const costPriceCents = assertCents(data.costPriceCents ?? 0, "costPriceCents");
  const salePriceCents = assertCents(data.salePriceCents ?? 0, "salePriceCents");
  const minStock =
    typeof data.minStock === "number" && data.minStock >= 0 ? data.minStock : 0;

  const productRef = db.collection("products").doc();
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(
      db
        .collection("products")
        .where("companyId", "==", caller.companyId)
        .where("sku", "==", sku)
        .limit(1),
    );
    if (!existing.empty) {
      throw new HttpsError("already-exists", `SKU ${sku} já cadastrado nesta empresa.`);
    }
    tx.set(productRef, {
      companyId: caller.companyId,
      name,
      sku,
      barcode: data.barcode ?? null,
      category,
      unit,
      costPriceCents,
      salePriceCents,
      minStock,
      cylinderControlled: data.cylinderControlled ?? false,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    const priceRef = db.collection("product_prices").doc();
    tx.set(priceRef, {
      productId: productRef.id,
      companyId: caller.companyId,
      costPriceCents,
      salePriceCents,
      effectiveFrom: FieldValue.serverTimestamp(),
      createdBy: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "INSERT",
      tableName: "products",
      recordId: productRef.id,
      newData: { name, sku, costPriceCents, salePriceCents },
      reason: "Cadastro de produto",
    });
  });

  return { productId: productRef.id, sku };
});
