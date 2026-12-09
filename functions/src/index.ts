// REIS GÁS PRO — Cloud Functions (Fases 1–5).
// Operações críticas em transação atômica do Firestore. O frontend nunca
// faz várias gravações independentes para uma mesma operação.
export { cancelOrder, createOrder, setUserRole } from "./orders";
export { createPurchase, receivePurchase } from "./purchases";
export { applyStockMovement } from "./stock";
export { closeCashRegister, openCashRegister } from "./cash";
export { DEFAULT_CARD_FEE_CENTS, setPaymentFee } from "./fees";
export { createProduct } from "./products";
export { updateDeliveryStatus } from "./deliveries";
export { redeemVoucher } from "./vouchers";
