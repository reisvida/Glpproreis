import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  assertNonEmptyString,
  db,
  FieldValue,
  requireCaller,
  requireRoles,
  writeAudit,
} from "./lib";

// REIS GÁS PRO — Entregas (Fase 4).
// updateDeliveryStatus é o único caminho de mudança de status da entrega:
// valida a transição, grava o evento (delivery_events) com quem fez e,
// quando houver, a observação — tudo na mesma transação, com auditoria.
// O entregador só pode mexer nas entregas atribuídas a ele (a regra do
// Firestore também nega a leitura das demais); a atribuição em si é feita
// por OWNER/MANAGER/SALESPERSON/CASHIER/STOCK na tela de Entregas.

const ALLOWED_NEXT: Record<string, string[]> = {
  WAITING: ["PICKING", "CANCELLED"],
  PICKING: ["READY", "CANCELLED"],
  READY: ["OUT_FOR_DELIVERY", "CANCELLED"],
  OUT_FOR_DELIVERY: ["EN_ROUTE", "FAILED_ATTEMPT", "CANCELLED"],
  EN_ROUTE: ["DELIVERED", "FAILED_ATTEMPT"],
  FAILED_ATTEMPT: ["OUT_FOR_DELIVERY", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const updateDeliveryStatus = onCall(async (request) => {
  const caller = requireCaller(request);
  requireRoles(caller, ["OWNER", "MANAGER", "SALESPERSON", "CASHIER", "STOCK", "DRIVER"]);
  const data = request.data as {
    deliveryOrderId?: string;
    status?: string;
    note?: string | null;
  };
  const deliveryOrderId = assertNonEmptyString(data.deliveryOrderId, "deliveryOrderId");
  const status = assertNonEmptyString(data.status, "status");
  const note = data.note ?? null;

  const result = await db.runTransaction(async (tx) => {
    const ref = db.collection("delivery_orders").doc(deliveryOrderId);
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpsError("not-found", "Entrega não encontrada.");
    }
    const order = snap.data() as FirebaseFirestore.DocumentData;
    if (order.companyId !== caller.companyId) {
      throw new HttpsError("permission-denied", "Entrega de outra empresa.");
    }
    if (caller.role === "DRIVER" && order.driverId !== caller.uid) {
      throw new HttpsError(
        "permission-denied",
        "O entregador só pode atualizar as entregas atribuídas a ele.",
      );
    }
    const current = order.status as string;
    if (!(ALLOWED_NEXT[current] ?? []).includes(status)) {
      throw new HttpsError(
        "failed-precondition",
        `Não é possível mudar de ${current} para ${status}.`,
      );
    }
    tx.update(ref, {
      status,
      updatedAt: FieldValue.serverTimestamp(),
    });
    const eventRef = db.collection("delivery_events").doc();
    tx.set(eventRef, {
      deliveryOrderId,
      companyId: caller.companyId,
      eventType: status,
      note,
      proofPhotoPath: null,
      latitude: null,
      longitude: null,
      createdBy: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      companyId: caller.companyId,
      userId: caller.uid,
      operation: "UPDATE",
      tableName: "delivery_orders",
      recordId: deliveryOrderId,
      oldData: { status: current },
      newData: { status },
      reason: note ?? undefined,
    });
    return { from: current, to: status };
  });

  return { deliveryOrderId, ...result };
});
