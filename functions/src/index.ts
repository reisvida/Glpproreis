// REIS GÁS PRO — Cloud Functions (Fase 1).
// Operações críticas em transação atômica do Firestore. O frontend nunca
// faz várias gravações independentes para uma mesma operação.
export { cancelOrder, createOrder, setUserRole } from "./orders";
export { receivePurchase } from "./purchases";
export { applyStockMovement } from "./stock";
export { closeCashRegister, openCashRegister } from "./cash";
export { DEFAULT_CARD_FEE_CENTS, setPaymentFee } from "./fees";
