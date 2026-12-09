"use client";

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import {
  callFn,
  listCompanyDocs,
  nextSaleNumber,
  type CustomerDoc,
  type Doc,
  type ProductDoc,
} from "../../lib/data";
import { getDb } from "../../lib/firebaseClient";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "../../lib/fees";
import { formatBRL, formatDate, parseBRLToCents, toDate } from "../../lib/format";
import { computeOrderPreview } from "../../lib/orderMath";
import type { Sale } from "../../lib/types";

// Fase 3 — Pedidos (vendas por atendimento/pedido, sem PDV).
// O pedido nasce no atendimento (telefone/WhatsApp), passa por separação,
// despacho e entrega. A confirmação é a Cloud Function createOrder, em
// UMA transação: baixa de estoque, itens, pagamentos múltiplos, entrega e
// auditoria. Cada linha mostra o que a venda rendeu de verdade: valor,
// taxa do cartão aplicada, valor líquido recebido e lucro líquido.
// Exemplo: custo R$ 90,00, venda R$ 105,00, taxa R$ 5,00 → líquido R$ 10,00.
interface OrderItem {
  productId: string;
  quantity: number;
  unitPriceCents: number;
}

interface OrderPayment {
  method: PaymentMethod;
  amount: string;
}

export default function PedidosPage() {
  const { profile } = useAuth();
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [customers, setCustomers] = useState<CustomerDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [customerId, setCustomerId] = useState("");
  const [channel, setChannel] = useState<"DELIVERY" | "WHATSAPP" | "IN_STORE">(
    "DELIVERY",
  );
  const [items, setItems] = useState<OrderItem[]>([]);
  const [itemProduct, setItemProduct] = useState("");
  const [itemQty, setItemQty] = useState("1");
  const [discount, setDiscount] = useState("0,00");
  const [deliveryFee, setDeliveryFee] = useState("0,00");
  const [payments, setPayments] = useState<OrderPayment[]>([
    { method: "PIX", amount: "" },
  ]);
  const [isAdvanceSale, setIsAdvanceSale] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [withDelivery, setWithDelivery] = useState(true);
  const [dName, setDName] = useState("");
  const [dPhone, setDPhone] = useState("");
  const [dAddress, setDAddress] = useState("");
  const [dNeighborhood, setDNeighborhood] = useState("");
  const [dCity, setDCity] = useState("Barra Mansa");
  const [voucherCode, setVoucherCode] = useState("");

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      const [salesSnap, prods, custs] = await Promise.all([
        getDocs(
          query(
            collection(getDb(), "sales"),
            where("companyId", "==", profile.companyId),
            orderBy("createdAt", "desc"),
            limit(100),
          ),
        ),
        listCompanyDocs("products", profile.companyId),
        listCompanyDocs("customers", profile.companyId),
      ]);
      setSales(
        salesSnap.docs.map(
          (doc) => ({ id: doc.id, ...(doc.data() as Omit<Sale, "id">) }),
        ),
      );
      setProducts((prods as ProductDoc[]).filter((p) => p.active));
      setCustomers(custs as CustomerDoc[]);
      if (prods.length > 0) setItemProduct(prods[0].id);
    } catch {
      setError("Não foi possível carregar os pedidos. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // Pré-seleciona o cliente vindo do Atendimento (?customer=<id>).
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const c = params.get("customer");
      if (c) {
        setCustomerId(c);
        setShowForm(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  const preview = useMemo(() => {
    const lines = items.map((item) => {
      const product = products.find((p) => p.id === item.productId);
      return {
        productId: item.productId,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        unitCostCents: product?.costPriceCents ?? 0,
        discountCents: 0,
      };
    });
    return computeOrderPreview({
      items: lines,
      discountCents: parseBRLToCents(discount),
      deliveryFeeCents: parseBRLToCents(deliveryFee),
      payments: payments.map((p) => ({
        method: p.method,
        amountCents: parseBRLToCents(p.amount),
      })),
    });
  }, [items, products, discount, deliveryFee, payments]);

  function addItem() {
    const product = products.find((p) => p.id === itemProduct);
    if (!product) return;
    const qty = Number(itemQty) || 1;
    setItems((prev) => [
      ...prev,
      { productId: product.id, quantity: qty, unitPriceCents: product.salePriceCents },
    ]);
  }

  function addPayment() {
    setPayments((prev) => [...prev, { method: "CASH", amount: "" }]);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    if (items.length === 0) {
      setError("Adicione ao menos um item ao pedido.");
      return;
    }
    if (!preview.balanced) {
      setError(
        `Os pagamentos (${formatBRL(preview.paidCents)}) não somam o total (${formatBRL(preview.totalCents)}).`,
      );
      return;
    }
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const result = await callFn<{ saleId: string }>("createOrder", {
        branchId: profile.branchId,
        saleNumber: nextSaleNumber(),
        customerId: customerId || null,
        channel,
        items: items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          unitPriceCents: i.unitPriceCents,
        })),
        payments: payments.map((p) => ({
          method: p.method,
          amountCents: parseBRLToCents(p.amount),
        })),
        discountCents: parseBRLToCents(discount),
        deliveryFeeCents: parseBRLToCents(deliveryFee),
        isAdvanceSale,
        scheduledDeliveryAt: scheduledAt
          ? new Date(scheduledAt).toISOString()
          : null,
        idempotencyKey:
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `key-${Date.now()}`,
        delivery: withDelivery
          ? {
              customerName: dName,
              customerPhone: dPhone || undefined,
              address: dAddress,
              neighborhood: dNeighborhood || undefined,
              city: dCity || undefined,
            }
          : null,
      });
      if (voucherCode.trim()) {
        try {
          await callFn("redeemVoucher", {
            code: voucherCode.trim(),
            saleId: result.saleId,
          });
        } catch (voucherErr) {
          setMessage(
            `Pedido confirmado, mas o vale não foi resgatado: ${
              voucherErr instanceof Error ? voucherErr.message : "erro no vale"
            }`,
          );
        }
      }
      if (!voucherCode.trim()) setMessage("Pedido confirmado.");
      setItems([]);
      setPayments([{ method: "PIX", amount: "" }]);
      setVoucherCode("");
      setShowForm(false);
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Não foi possível confirmar o pedido: ${err.message}`
          : "Não foi possível confirmar o pedido.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel(sale: Sale) {
    const reason = window.prompt(
      `Cancelar o pedido ${sale.saleNumber}? Informe o motivo (obrigatório):`,
    );
    if (!reason) return;
    setError("");
    try {
      await callFn("cancelOrder", { saleId: sale.id, reason });
      setMessage(`Pedido ${sale.saleNumber} cancelado com estorno.`);
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível cancelar o pedido.",
      );
    }
  }

  return (
    <AppShell>
      <h1>Pedidos</h1>
      <p className="muted">
        Pedidos do recebimento até a entrega. A criação é por atendimento
        (telefone/WhatsApp) — sem PDV de balcão.
      </p>
      {error && <p className="error">{error}</p>}
      {message && <p>{message}</p>}

      <p>
        <button
          type="button"
          className="button"
          onClick={() => setShowForm((v) => !v)}
        >
          {showForm ? "Fechar novo pedido" : "Novo pedido"}
        </button>
      </p>

      {showForm && (
        <div className="card" style={{ maxWidth: "900px" }}>
          <h2>Novo pedido</h2>
          <form onSubmit={handleSubmit}>
            <div className="form-row">
              <div>
                <label htmlFor="o-customer">Cliente</label>
                <select
                  id="o-customer"
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    const c = customers.find((x) => x.id === e.target.value);
                    if (c) {
                      setDName(c.name);
                      setDPhone(c.phone ?? "");
                    }
                  }}
                >
                  <option value="">Consumidor final (sem cadastro)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `· ${c.phone}` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="o-channel">Canal</label>
                <select
                  id="o-channel"
                  value={channel}
                  onChange={(e) =>
                    setChannel(e.target.value as typeof channel)
                  }
                >
                  <option value="DELIVERY">Entrega (telefone)</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="IN_STORE">Balcão / retirada</option>
                </select>
              </div>
            </div>

            <h3>Itens</h3>
            <div className="form-row">
              <div>
                <label htmlFor="o-item">Produto</label>
                <select
                  id="o-item"
                  value={itemProduct}
                  onChange={(e) => setItemProduct(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatBRL(p.salePriceCents)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="o-qty">Quantidade</label>
                <input
                  id="o-qty"
                  inputMode="numeric"
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                />
              </div>
              <div>
                <label>&nbsp;</label>
                <button type="button" className="button-ghost" onClick={addItem}>
                  Adicionar item
                </button>
              </div>
            </div>
            {items.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Qtd.</th>
                    <th>Preço un.</th>
                    <th>Total</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, idx) => (
                    <tr key={`${item.productId}-${idx}`}>
                      <td>
                        {products.find((p) => p.id === item.productId)?.name}
                      </td>
                      <td>{item.quantity}</td>
                      <td>{formatBRL(item.unitPriceCents)}</td>
                      <td>
                        {formatBRL(item.quantity * item.unitPriceCents)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="button-ghost"
                          onClick={() =>
                            setItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remover
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="form-row">
              <div>
                <label htmlFor="o-discount">Desconto (R$)</label>
                <input
                  id="o-discount"
                  inputMode="decimal"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="o-fee">Taxa de entrega (R$)</label>
                <input
                  id="o-fee"
                  inputMode="decimal"
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="o-voucher">Vale Gás (código, opcional)</label>
                <input
                  id="o-voucher"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value)}
                  placeholder="Ex.: VALE-1234"
                />
              </div>
            </div>

            <h3>Pagamentos (podem ser vários na mesma venda)</h3>
            {payments.map((payment, idx) => (
              <div className="form-row" key={idx}>
                <div>
                  <label>Forma</label>
                  <select
                    value={payment.method}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((p, i) =>
                          i === idx
                            ? { ...p, method: e.target.value as PaymentMethod }
                            : p,
                        ),
                      )
                    }
                  >
                    {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map(
                      (m) => (
                        <option key={m} value={m}>
                          {PAYMENT_METHOD_LABELS[m]}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <div>
                  <label>Valor (R$)</label>
                  <input
                    inputMode="decimal"
                    value={payment.amount}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((p, i) =>
                          i === idx ? { ...p, amount: e.target.value } : p,
                        ),
                      )
                    }
                    required
                  />
                </div>
              </div>
            ))}
            <p>
              <button type="button" className="button-ghost" onClick={addPayment}>
                Adicionar pagamento
              </button>
            </p>

            <div className="kpis">
              <div className="kpi">
                <span>Total do pedido</span>
                <strong>{formatBRL(preview.totalCents)}</strong>
              </div>
              <div className="kpi">
                <span>Pago</span>
                <strong>{formatBRL(preview.paidCents)}</strong>
              </div>
              <div className="kpi">
                <span>Taxas de cartão</span>
                <strong>{formatBRL(preview.cardFeesCents)}</strong>
              </div>
              <div className="kpi">
                <span>Lucro líquido previsto</span>
                <strong className={preview.netProfitCents >= 0 ? "positive" : "negative"}>
                  {formatBRL(preview.netProfitCents)}
                </strong>
              </div>
            </div>
            {!preview.balanced && items.length > 0 && (
              <p className="error">
                Os pagamentos ainda não somam o total do pedido.
              </p>
            )}

            <label>
              <input
                type="checkbox"
                checked={withDelivery}
                onChange={(e) => setWithDelivery(e.target.checked)}
                style={{ width: "auto" }}
              />{" "}
              Entrega (cria a entrega na central de despacho)
            </label>
            {withDelivery && (
              <div className="form-row">
                <div>
                  <label htmlFor="o-dname">Quem recebe</label>
                  <input
                    id="o-dname"
                    value={dName}
                    onChange={(e) => setDName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="o-dphone">Telefone</label>
                  <input
                    id="o-dphone"
                    value={dPhone}
                    onChange={(e) => setDPhone(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="o-daddr">Endereço</label>
                  <input
                    id="o-daddr"
                    value={dAddress}
                    onChange={(e) => setDAddress(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="o-dneigh">Bairro</label>
                  <input
                    id="o-dneigh"
                    value={dNeighborhood}
                    onChange={(e) => setDNeighborhood(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="o-dcity">Cidade</label>
                  <input
                    id="o-dcity"
                    value={dCity}
                    onChange={(e) => setDCity(e.target.value)}
                  />
                </div>
              </div>
            )}
            <label>
              <input
                type="checkbox"
                checked={isAdvanceSale}
                onChange={(e) => setIsAdvanceSale(e.target.checked)}
                style={{ width: "auto" }}
              />{" "}
              Venda antecipada (pago hoje, entrega futura)
            </label>
            <div className="form-row">
              <div>
                <label htmlFor="o-sched">Agendar entrega para</label>
                <input
                  id="o-sched"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                />
              </div>
            </div>
            <p>
              <button type="submit" className="button" disabled={saving}>
                {saving ? "Confirmando…" : "Confirmar pedido"}
              </button>
            </p>
          </form>
        </div>
      )}

      {loading ? (
        <p>Carregando…</p>
      ) : sales.length === 0 ? (
        <div className="empty">
          <p>Nenhum pedido registrado ainda.</p>
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Pedido</th>
              <th>Data</th>
              <th>Status</th>
              <th>Valor da venda</th>
              <th>Taxa do cartão</th>
              <th>Valor líquido recebido</th>
              <th>Lucro líquido</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {sales.map((sale) => (
              <tr key={sale.id}>
                <td>{sale.saleNumber}</td>
                <td>{formatDate(toDate(sale.createdAt))}</td>
                <td>{sale.status}</td>
                <td>{formatBRL(sale.totalCents)}</td>
                <td>{formatBRL(sale.cardFeesCents ?? 0)}</td>
                <td>{formatBRL(sale.totalCents - (sale.cardFeesCents ?? 0))}</td>
                <td>{formatBRL(sale.netProfitCents ?? 0)}</td>
                <td>
                  {sale.status === "CONFIRMED" && (
                    <button
                      type="button"
                      className="button-ghost"
                      onClick={() => void handleCancel(sale)}
                    >
                      Cancelar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AppShell>
  );
}
