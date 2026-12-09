import * as admin from "firebase-admin";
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

// REIS GÁS PRO — Pedidos (vendas por atendimento/pedido, sem PDV).
// createOrder confirma o pedido em UMA transação: baixa de estoque,
// itens, pagamentos (múltiplos, sem duplicata), entrega e auditoria.
// cancelOrder exige justificativa e gera estorno auditável de estoque
// e financeiro. A venda original nunca é apagada.

interface OrderItemInput {
  productId: string;
  quantity: number;
  unitPriceCents: number;
  discountCents?: number;
}

interface PaymentInput {
  method: "CASH" | "PIX" | "DEBIT" | "CREDIT" | "TRANSFER" | "OTHER";
  amountCents: number;
  reference?: string;
  /** Taxa da maquininha/cartão: percentual (ex.: 2.5 = 2,5%) e/ou valor fixo em centavos. Configurável por forma de pagamento / bandeira / parcelamento (coleção payment_fees). */
  feePercent?: number;
  feeFixedCents?: number;
  brand?: string;
  installments?: number;
}

const BALANCE_FIELD = "fullQty";

export const createOrder = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "SALESPERSON", "CASHIER"]);
  const data = request.data as {
    branchId?: string;
    saleNumber?: string;
    customerId?: string | null;
    channel?: "IN_STORE" | "DELIVERY" | "WHATSAPP";
    items?: OrderItemInput[];
    payments?: PaymentInput[];
    discountCents?: number;
    deliveryFeeCents?: number;
    isAdvanceSale?: boolean;
    scheduledDeliveryAt?: string | null;
    idempotencyKey?: string;
    delivery?: {
      customerName: string;
      customerPhone?: string;
      address: string;
      neighborhood?: string;
      city?: string;
    } | null;
  };

  const branchId = assertNonEmptyString(data.branchId ?? caller.branchId, "branchId");
  const saleNumber = assertNonEmptyString(data.saleNumber, "saleNumber");
  const items = data.items ?? [];
  const payments = data.payments ?? [];
  if (items.length === 0) {
    throw new HttpsError("invalid-argument", "O pedido precisa de ao menos um item.");
  }
  const discountCents = assertCents(data.discountCents ?? 0, "discountCents");
  const deliveryFeeCents = assertCents(data.deliveryFeeCents ?? 0, "deliveryFeeCents");
  const idempotencyKey = data.idempotencyKey
    ? assertNonEmptyString(data.idempotencyKey, "idempotencyKey")
    : null;

  for (const item of items) {
    assertNonEmptyString(item.productId, "items[].productId");
    if (typeof item.quantity !== "number" || item.quantity <= 0) {
      throw new HttpsError("invalid-argument", "items[].quantity deve ser maior que zero.");
    }
    assertCents(item.unitPriceCents, "items[].unitPriceCents");
    assertCents(item.discountCents ?? 0, "items[].discountCents");
  }
  const seenPayments = new Set<string>();
  for (const payment of payments) {
    assertCents(payment.amountCents, "payments[].amountCents", true);
    const feePercent = payment.feePercent ?? 0;
    if (typeof feePercent !== "number" || feePercent < 0 || feePercent > 100) {
      throw new HttpsError("invalid-argument", "payments[].feePercent deve estar entre 0 e 100.");
    }
    assertCents(payment.feeFixedCents ?? 0, "payments[].feeFixedCents");
    const key = `${payment.method}|${payment.amountCents}|${payment.reference ?? ""}`;
    if (seenPayments.has(key)) {
      throw new HttpsError("invalid-argument", "Pagamento duplicado no mesmo pedido.");
    }
    seenPayments.add(key);
  }
  // Taxa do cartão: a taxa aplicada é resolvida DENTRO da transação, a
  // partir da configuração vigente (payment_fees), e congelada no pagamento.
  // Ordem: (1) taxa explícita enviada pelo cliente (ex.: a máquina cobrou
  // diferente); (2) configuração ativa da empresa para o método/bandeira/
  // parcelamento; (3) padrão confirmado pelo Diego: R$ 5,00 fixos (500
  // centavos) por pagamento no cartão (débito/crédito). Outros métodos: 0.
  // feeCents = arredondamento(amountCents * feePercent / 100) + feeFixedCents.
  // A taxa SEMPRE subtrai do lucro, nunca soma.
  const subtotalCents = items.reduce(
    (sum, item) =>
      sum + Math.round(item.quantity * item.unitPriceCents) - (item.discountCents ?? 0),
    0,
  );
  const totalCents = subtotalCents - discountCents + deliveryFeeCents;
  if (totalCents < 0) {
    throw new HttpsError("invalid-argument", "Total do pedido não pode ser negativo.");
  }
  const paidCents = payments.reduce((sum, p) => sum + p.amountCents, 0);
  if (paidCents !== totalCents) {
    throw new HttpsError(
      "invalid-argument",
      `Pagamentos (${paidCents} centavos) não somam o total (${totalCents} centavos).`,
    );
  }

  const saleRef = db.collection("sales").doc();
  const result = await db.runTransaction(async (tx) => {
    // Idempotência: mesma chave, mesmo pedido de volta.
    if (idempotencyKey) {
      const existing = await tx.get(
        db
          .collection("sales")
          .where("companyId", "==", caller.companyId)
          .where("idempotencyKey", "==", idempotencyKey)
          .limit(1),
      );
      if (!existing.empty) {
        return { saleId: existing.docs[0].id, reused: true };
      }
    }
    const numberTaken = await tx.get(
      db
        .collection("sales")
        .where("companyId", "==", caller.companyId)
        .where("saleNumber", "==", saleNumber)
        .limit(1),
    );
    if (!numberTaken.empty) {
      throw new HttpsError("already-exists", `Número de pedido ${saleNumber} já existe.`);
    }

    // Taxa do cartão resolvida aqui, na transação, com a configuração vigente.
    // A taxa aplicada é congelada em cada pagamento (feeCents, feePercent,
    // feeFixedCents, feeSource): mudar a configuração depois NÃO recalcula
    // vendas antigas — vale só para as vendas novas.
    const DEFAULT_CARD_FEE_CENTS = 500; // R$ 5,00 fixos, padrão confirmado.
    const feeConfigs = new Map<string, FirebaseFirestore.DocumentData>();
    for (const method of new Set(payments.map((p) => p.method))) {
      const configsSnap = await tx.get(
        db
          .collection("payment_fees")
          .where("companyId", "==", caller.companyId)
          .where("method", "==", method)
          .where("active", "==", true),
      );
      for (const doc of configsSnap.docs) {
        const cfg = doc.data();
        const key = `${method}|${cfg.brand ?? ""}|${cfg.installments ?? ""}`;
        if (!feeConfigs.has(key)) feeConfigs.set(key, cfg);
      }
    }
    const paymentsWithFees = payments.map((payment) => {
      let feePercent = payment.feePercent;
      let feeFixedCents = payment.feeFixedCents;
      let feeSource: "OVERRIDE" | "CONFIG" | "DEFAULT" | "NONE" = "NONE";
      if (feePercent !== undefined || feeFixedCents !== undefined) {
        feePercent = feePercent ?? 0;
        feeFixedCents = feeFixedCents ?? 0;
        feeSource = "OVERRIDE";
      } else {
        const brand = payment.brand ?? "";
        const installments = payment.installments ?? "";
        const cfg =
          feeConfigs.get(`${payment.method}|${brand}|${installments}`) ??
          feeConfigs.get(`${payment.method}|${brand}|`) ??
          feeConfigs.get(`${payment.method}||`);
        if (cfg) {
          feePercent = (cfg.feePercent as number) ?? 0;
          feeFixedCents = (cfg.feeFixedCents as number) ?? 0;
          feeSource = "CONFIG";
        } else if (payment.method === "DEBIT" || payment.method === "CREDIT") {
          feePercent = 0;
          feeFixedCents = DEFAULT_CARD_FEE_CENTS;
          feeSource = "DEFAULT";
        } else {
          feePercent = 0;
          feeFixedCents = 0;
        }
      }
      const feeCents =
        Math.round((payment.amountCents * feePercent) / 100) + feeFixedCents;
      return {
        ...payment,
        feePercent,
        feeFixedCents,
        feeCents,
        feeSource,
        netAmountCents: payment.amountCents - feeCents,
      };
    });
    const cardFeesCents = paymentsWithFees.reduce((sum, p) => sum + p.feeCents, 0);

    // Custo de entrada no momento da venda: lido do produto (costPriceCents,
    // atualizado a cada recebimento de compra) e congelado no item da venda.
    // Exemplo do Diego: custo R$ 90,00 (9000), venda R$ 105,00 (10500).
    const unitCosts = new Map<string, number>();
    for (const item of items) {
      const productSnap = await tx.get(db.collection("products").doc(item.productId));
      if (!productSnap.exists) {
        throw new HttpsError("not-found", `Produto ${item.productId} não encontrado.`);
      }
      const product = productSnap.data() as FirebaseFirestore.DocumentData;
      if (product.companyId !== caller.companyId) {
        throw new HttpsError("permission-denied", "Produto de outra empresa.");
      }
      unitCosts.set(item.productId, (product.costPriceCents as number) ?? 0);
    }
    const costCents = items.reduce(
      (sum, item) =>
        sum + Math.round(item.quantity * (unitCosts.get(item.productId) ?? 0)),
      0,
    );
    // Lucro bruto = receita dos produtos (subtotal − desconto) − custo.
    const grossProfitCents = subtotalCents - discountCents - costCents;
    // Lucro líquido = lucro bruto + taxa de entrega cobrada − taxas de cartão.
    // A taxa SEMPRE subtrai: 105 − 90 = 15 bruto; 15 − 5 (taxa) = 10 líquido.
    // (Despesas gerais — aluguel, energia, combustível — não entram aqui;
    // entram no resultado operacional, separadas da margem por venda.)
    const netProfitCents = grossProfitCents + deliveryFeeCents - cardFeesCents;

    // Cheque de estoque + baixa, por item.
    for (const item of items) {
      const balanceId = `${caller.companyId}_${branchId}_${item.productId}`;
      const balanceRef = db.collection("stock_balances").doc(balanceId);
      const balanceSnap = await tx.get(balanceRef);
      const current = (balanceSnap.data()?.[BALANCE_FIELD] as number | undefined) ?? 0;
      if (current < item.quantity) {
        throw new HttpsError(
          "failed-precondition",
          `Estoque insuficiente do produto ${item.productId} (disponível: ${current}).`,
        );
      }
      tx.update(balanceRef, {
        [BALANCE_FIELD]: current - item.quantity,
        updatedAt: now(),
      });
      const movementRef = db.collection("stock_movements").doc();
      tx.set(movementRef, {
        companyId: caller.companyId,
        branchId,
        productId: item.productId,
        movementType: "SALE_OUT",
        quantity: item.quantity,
        balanceField: BALANCE_FIELD,
        direction: "OUT",
        origin: "Depósito",
        destination: "Cliente",
        justification: `Pedido ${saleNumber}`,
        referenceType: "sale",
        referenceId: saleRef.id,
        userId: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    tx.set(saleRef, {
      companyId: caller.companyId,
      branchId,
      saleNumber,
      customerId: data.customerId ?? null,
      salespersonId: caller.uid,
      channel: data.channel ?? "IN_STORE",
      status: "CONFIRMED",
      subtotalCents,
      discountCents,
      deliveryFeeCents,
      totalCents,
      costCents,
      grossProfitCents,
      cardFeesCents,
      netProfitCents,
      isAdvanceSale: data.isAdvanceSale ?? false,
      scheduledDeliveryAt: data.scheduledDeliveryAt
        ? admin.firestore.Timestamp.fromDate(new Date(data.scheduledDeliveryAt))
        : null,
      idempotencyKey,
      cancellationReason: null,
      cancelledBy: null,
      cancelledAt: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    for (const item of items) {
      const itemRef = db.collection("sale_items").doc();
      tx.set(itemRef, {
        saleId: saleRef.id,
        companyId: caller.companyId,
        productId: item.productId,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        unitCostCents: unitCosts.get(item.productId) ?? 0,
        discountCents: item.discountCents ?? 0,
        totalCents:
          Math.round(item.quantity * item.unitPriceCents) - (item.discountCents ?? 0),
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    for (const payment of paymentsWithFees) {
      const paymentRef = db.collection("payments").doc();
      tx.set(paymentRef, {
        saleId: saleRef.id,
        companyId: caller.companyId,
        method: payment.method,
        amountCents: payment.amountCents,
        feePercent: payment.feePercent,
        feeFixedCents: payment.feeFixedCents,
        feeCents: payment.feeCents,
        feeSource: payment.feeSource,
        netAmountCents: payment.netAmountCents,
        brand: payment.brand ?? null,
        installments: payment.installments ?? 1,
        reference: payment.reference ?? null,
        receivedAt: FieldValue.serverTimestamp(),
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    if (data.delivery) {
      const deliveryRef = db.collection("delivery_orders").doc();
      tx.set(deliveryRef, {
        saleId: saleRef.id,
        companyId: caller.companyId,
        branchId,
        driverId: null,
        status: "WAITING",
        customerName: data.delivery.customerName,
        customerPhone: data.delivery.customerPhone ?? null,
        address: data.delivery.address,
        neighborhood: data.delivery.neighborhood ?? null,
        city: data.delivery.city ?? null,
        latitude: null,
        longitude: null,
        notes: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "INSERT",
      tableName: "sales",
      recordId: saleRef.id,
      newData: { saleNumber, totalCents, status: "CONFIRMED", netProfitCents },
      reason: "Pedido confirmado via atendimento",
    });
    return {
      saleId: saleRef.id,
      reused: false,
      grossProfitCents,
      cardFeesCents,
      netProfitCents,
    };
  });

  return {
    ...result,
    saleNumber,
    totalCents,
    grossProfitCents: result.reused ? undefined : result.grossProfitCents,
    cardFeesCents: result.reused ? undefined : result.cardFeesCents,
    netProfitCents: result.reused ? undefined : result.netProfitCents,
  };
});

export const cancelOrder = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER"]);
  const data = request.data as { saleId?: string; reason?: string };
  const saleId = assertNonEmptyString(data.saleId, "saleId");
  const reason = assertNonEmptyString(data.reason, "reason");

  await db.runTransaction(async (tx) => {
    const saleRef = db.collection("sales").doc(saleId);
    const saleSnap = await tx.get(saleRef);
    if (!saleSnap.exists) {
      throw new HttpsError("not-found", "Pedido não encontrado.");
    }
    const sale = saleSnap.data() as FirebaseFirestore.DocumentData;
    if (sale.companyId !== caller.companyId) {
      throw new HttpsError("permission-denied", "Pedido de outra empresa.");
    }
    if (sale.status !== "CONFIRMED") {
      throw new HttpsError(
        "failed-precondition",
        `Só é possível cancelar um pedido confirmado (status atual: ${sale.status}).`,
      );
    }

    // Estorno de estoque, item a item.
    const itemsSnap = await tx.get(
      db.collection("sale_items").where("saleId", "==", saleId),
    );
    for (const itemDoc of itemsSnap.docs) {
      const item = itemDoc.data();
      const balanceId = `${caller.companyId}_${sale.branchId}_${item.productId}`;
      const balanceRef = db.collection("stock_balances").doc(balanceId);
      const balanceSnap = await tx.get(balanceRef);
      const current = (balanceSnap.data()?.[BALANCE_FIELD] as number | undefined) ?? 0;
      tx.update(balanceRef, {
        [BALANCE_FIELD]: current + (item.quantity as number),
        updatedAt: now(),
      });
      const movementRef = db.collection("stock_movements").doc();
      tx.set(movementRef, {
        companyId: caller.companyId,
        branchId: sale.branchId,
        productId: item.productId,
        movementType: "RETURN_IN",
        quantity: item.quantity,
        balanceField: BALANCE_FIELD,
        direction: "IN",
        origin: "Cliente",
        destination: "Depósito",
        justification: `Estorno do pedido ${sale.saleNumber}: ${reason}`,
        referenceType: "sale",
        referenceId: saleId,
        userId: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    // Estorno financeiro: saída no caixa aberto da unidade, se houver.
    const openRegister = await tx.get(
      db
        .collection("cash_registers")
        .where("companyId", "==", caller.companyId)
        .where("branchId", "==", sale.branchId)
        .where("status", "==", "OPEN")
        .limit(1),
    );
    if (!openRegister.empty) {
      const movementRef = db.collection("cash_movements").doc();
      tx.set(movementRef, {
        cashRegisterId: openRegister.docs[0].id,
        companyId: caller.companyId,
        kind: "OUT",
        amountCents: sale.totalCents as number,
        description: `Estorno do pedido ${sale.saleNumber}: ${reason}`,
        saleId,
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    tx.update(saleRef, {
      status: "CANCELLED",
      cancellationReason: reason,
      cancelledBy: caller.uid,
      cancelledAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "UPDATE",
      tableName: "sales",
      recordId: saleId,
      oldData: { status: "CONFIRMED", totalCents: sale.totalCents },
      newData: { status: "CANCELLED" },
      reason,
    });
  });

  return { saleId, status: "CANCELLED" };
});

/**
 * Define papel e empresa de um usuário. SOMENTE backend: a Custom Claim
 * é a fonte do papel; o documento profiles/{uid} é espelhado aqui.
 * O usuário nunca define o próprio papel.
 */
export const setUserRole = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER"]);
  const data = request.data as {
    targetUid?: string;
    role?: string;
    companyId?: string;
    branchId?: string | null;
  };
  const targetUid = assertNonEmptyString(data.targetUid, "targetUid");
  const role = assertNonEmptyString(data.role, "role") as
    | "OWNER"
    | "MANAGER"
    | "CASHIER"
    | "STOCK"
    | "SALESPERSON"
    | "DRIVER";
  if (!["OWNER", "MANAGER", "CASHIER", "STOCK", "SALESPERSON", "DRIVER"].includes(role)) {
    throw new HttpsError("invalid-argument", "Papel inválido.");
  }
  const companyId = assertNonEmptyString(data.companyId, "companyId");

  await admin.auth().setCustomUserClaims(targetUid, {
    role,
    companyId,
    branchId: data.branchId ?? null,
  });
  await db
    .collection("profiles")
    .doc(targetUid)
    .set(
      {
        companyId,
        branchId: data.branchId ?? null,
        role,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  return { targetUid, role, companyId };
});
