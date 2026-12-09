"use client";

import {
  addDoc,
  collection,
  serverTimestamp,
} from "firebase/firestore";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import {
  CYLINDER_STATUS_LABELS,
  callFn,
  listCompanyDocs,
  type Doc,
  type ProductDoc,
  type StockBalanceDoc,
} from "../../lib/data";
import { getDb } from "../../lib/firebaseClient";
import { formatDateTime, toDate } from "../../lib/format";

// Fase 2 — Estoque e vasilhames.
// Saldos (cheios, vazios, danificados, manutenção, com clientes, com
// fornecedores) só mudam por movimentação auditável, via Cloud Function
// applyStockMovement — nunca por edição direta (as regras negam).
// Vasilhames individuais ficam em cylinder_assets; o comodato é o
// vasilhame com status WITH_CUSTOMER.
const BALANCE_FIELDS = [
  { value: "fullQty", label: "Cheios" },
  { value: "emptyQty", label: "Vazios" },
  { value: "damagedQty", label: "Danificados" },
  { value: "maintenanceQty", label: "Em manutenção" },
  { value: "withCustomersQty", label: "Com clientes" },
  { value: "withSuppliersQty", label: "Com fornecedores" },
  { value: "ownQty", label: "Próprios" },
  { value: "thirdPartyQty", label: "De terceiros" },
] as const;

const MOVEMENT_TYPES = [
  "PURCHASE_IN",
  "SALE_OUT",
  "RETURN_IN",
  "RETURN_OUT",
  "ADJUSTMENT_IN",
  "ADJUSTMENT_OUT",
  "DAMAGE",
  "MAINTENANCE_IN",
  "MAINTENANCE_OUT",
  "INVENTORY",
];

export default function EstoquePage() {
  const { profile } = useAuth();
  const canMove =
    profile?.role === "OWNER" ||
    profile?.role === "MANAGER" ||
    profile?.role === "STOCK";
  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [balances, setBalances] = useState<StockBalanceDoc[]>([]);
  const [movements, setMovements] = useState<Doc[]>([]);
  const [cylinders, setCylinders] = useState<Doc[]>([]);
  const [customers, setCustomers] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const [mProduct, setMProduct] = useState("");
  const [mField, setMField] = useState("fullQty");
  const [mDirection, setMDirection] = useState<"IN" | "OUT">("IN");
  const [mType, setMType] = useState("ADJUSTMENT_IN");
  const [mQty, setMQty] = useState("1");
  const [mJustification, setMJustification] = useState("");

  const [cProduct, setCProduct] = useState("");
  const [cSerial, setCSerial] = useState("");
  const [cStatus, setCStatus] = useState("FULL");
  const [cOwner, setCOwner] = useState<"OWN" | "THIRD_PARTY">("OWN");
  const [cCustomer, setCCustomer] = useState("");

  const productName = useMemo(() => {
    const map = new Map(products.map((p) => [p.id, p.name]));
    return (id: string) => map.get(id) ?? id;
  }, [products]);
  const customerName = useMemo(() => {
    const map = new Map(customers.map((c) => [c.id, (c.name as string) ?? c.id]));
    return (id: string) => map.get(id) ?? id;
  }, [customers]);

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      const [prods, bals, movs, cyls, custs] = await Promise.all([
        listCompanyDocs("products", profile.companyId),
        listCompanyDocs("stock_balances", profile.companyId),
        listCompanyDocs("stock_movements", profile.companyId, [], 50),
        listCompanyDocs("cylinder_assets", profile.companyId),
        listCompanyDocs("customers", profile.companyId),
      ]);
      setProducts(prods as ProductDoc[]);
      setBalances(bals as StockBalanceDoc[]);
      setMovements(movs);
      setCylinders(cyls);
      setCustomers(custs);
      if (prods.length > 0 && !mProduct) setMProduct(prods[0].id);
      if (prods.length > 0 && !cProduct) setCProduct(prods[0].id);
    } catch {
      setError("Não foi possível carregar o estoque. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  async function handleMovement(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    setError("");
    setMessage("");
    setSaving(true);
    try {
      await callFn("applyStockMovement", {
        branchId: profile.branchId,
        productId: mProduct,
        movementType: mType,
        quantity: Number(mQty),
        balanceField: mField,
        direction: mDirection,
        justification: mJustification || null,
      });
      setMessage("Movimentação registrada.");
      setMJustification("");
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível movimentar o estoque.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCylinder(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    setError("");
    setMessage("");
    setSaving(true);
    try {
      await addDoc(collection(getDb(), "cylinder_assets"), {
        companyId: profile.companyId,
        branchId: profile.branchId,
        productId: cProduct,
        serialNumber: cSerial || null,
        status: cStatus,
        ownerType: cOwner,
        currentCustomerId: cCustomer || null,
        currentLocation: null,
        notes: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMessage("Vasilhame registrado.");
      setCSerial("");
      await load();
    } catch {
      setError("Não foi possível registrar o vasilhame.");
    } finally {
      setSaving(false);
    }
  }

  const lowStock = balances.filter((b) => {
    const p = products.find((prod) => prod.id === b.productId);
    return p && b.fullQty < p.minStock;
  });
  const comodato = cylinders.filter((c) => c.status === "WITH_CUSTOMER");

  return (
    <AppShell>
      <h1>Estoque</h1>
      <p className="muted">
        Botijões cheios, vazios, danificados, em manutenção, com clientes e
        com fornecedores. Toda mudança passa por movimentação auditável.
      </p>
      {error && <p className="error">{error}</p>}
      {message && <p>{message}</p>}

      {loading ? (
        <p>Carregando…</p>
      ) : (
        <>
          {lowStock.length > 0 && (
            <div className="card">
              <h2>Alerta de estoque mínimo</h2>
              <ul>
                {lowStock.map((b) => (
                  <li key={b.id}>
                    {productName(b.productId)}: {b.fullQty} cheios (mínimo{" "}
                    {products.find((p) => p.id === b.productId)?.minStock ?? 0})
                  </li>
                ))}
              </ul>
            </div>
          )}

          <h2>Saldos por produto</h2>
          {balances.length === 0 ? (
            <div className="empty">
              <p>
                Sem saldos ainda. O primeiro saldo nasce no recebimento de uma
                compra (Compras → Receber).
              </p>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Cheios</th>
                  <th>Vazios</th>
                  <th>Danif.</th>
                  <th>Manut.</th>
                  <th>Com clientes</th>
                  <th>Com fornec.</th>
                </tr>
              </thead>
              <tbody>
                {balances.map((b) => (
                  <tr key={b.id}>
                    <td>{productName(b.productId)}</td>
                    <td>{b.fullQty}</td>
                    <td>{b.emptyQty}</td>
                    <td>{b.damagedQty}</td>
                    <td>{b.maintenanceQty}</td>
                    <td>{b.withCustomersQty}</td>
                    <td>{b.withSuppliersQty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {canMove && products.length > 0 && (
            <div className="card">
              <h2>Nova movimentação</h2>
              <form onSubmit={handleMovement}>
                <div className="form-row">
                  <div>
                    <label htmlFor="m-product">Produto</label>
                    <select
                      id="m-product"
                      value={mProduct}
                      onChange={(e) => setMProduct(e.target.value)}
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-field">Coluna do saldo</label>
                    <select
                      id="m-field"
                      value={mField}
                      onChange={(e) => setMField(e.target.value)}
                    >
                      {BALANCE_FIELDS.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-dir">Sentido</label>
                    <select
                      id="m-dir"
                      value={mDirection}
                      onChange={(e) =>
                        setMDirection(e.target.value as "IN" | "OUT")
                      }
                    >
                      <option value="IN">Entrada</option>
                      <option value="OUT">Saída</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-type">Tipo</label>
                    <select
                      id="m-type"
                      value={mType}
                      onChange={(e) => setMType(e.target.value)}
                    >
                      {MOVEMENT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-qty">Quantidade</label>
                    <input
                      id="m-qty"
                      inputMode="numeric"
                      value={mQty}
                      onChange={(e) => setMQty(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="m-just">Justificativa</label>
                    <input
                      id="m-just"
                      value={mJustification}
                      onChange={(e) => setMJustification(e.target.value)}
                      placeholder="Ex.: contagem de inventário"
                      required
                    />
                  </div>
                </div>
                <p>
                  <button type="submit" className="button" disabled={saving}>
                    {saving ? "Registrando…" : "Registrar movimentação"}
                  </button>
                </p>
              </form>
            </div>
          )}

          <h2>Últimas movimentações</h2>
          {movements.length === 0 ? (
            <p className="muted">Nenhuma movimentação registrada.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Produto</th>
                  <th>Tipo</th>
                  <th>Qtd.</th>
                  <th>Sentido</th>
                  <th>Justificativa</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td>{formatDateTime(toDate(m.createdAt))}</td>
                    <td>{productName(m.productId as string)}</td>
                    <td>{m.movementType as string}</td>
                    <td>{m.quantity as number}</td>
                    <td>{m.direction as string}</td>
                    <td>{(m.justification as string) ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h2>Vasilhames e comodato</h2>
          <p className="muted">
            {comodato.length} vasilhame(s) em comodato (com clientes).
          </p>
          {canMove && products.length > 0 && (
            <div className="card">
              <h3>Registrar vasilhame</h3>
              <form onSubmit={handleCylinder}>
                <div className="form-row">
                  <div>
                    <label htmlFor="c-product">Produto</label>
                    <select
                      id="c-product"
                      value={cProduct}
                      onChange={(e) => setCProduct(e.target.value)}
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="c-serial">Nº de série</label>
                    <input
                      id="c-serial"
                      value={cSerial}
                      onChange={(e) => setCSerial(e.target.value)}
                      placeholder="Opcional"
                    />
                  </div>
                  <div>
                    <label htmlFor="c-status">Status</label>
                    <select
                      id="c-status"
                      value={cStatus}
                      onChange={(e) => setCStatus(e.target.value)}
                    >
                      {Object.entries(CYLINDER_STATUS_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="c-owner">Propriedade</label>
                    <select
                      id="c-owner"
                      value={cOwner}
                      onChange={(e) =>
                        setCOwner(e.target.value as "OWN" | "THIRD_PARTY")
                      }
                    >
                      <option value="OWN">Próprio</option>
                      <option value="THIRD_PARTY">De terceiros</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="c-customer">Cliente (se com cliente)</label>
                    <select
                      id="c-customer"
                      value={cCustomer}
                      onChange={(e) => setCCustomer(e.target.value)}
                    >
                      <option value="">—</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name as string}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p>
                  <button type="submit" className="button" disabled={saving}>
                    Registrar vasilhame
                  </button>
                </p>
              </form>
            </div>
          )}
          {cylinders.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Série</th>
                  <th>Status</th>
                  <th>Propriedade</th>
                  <th>Cliente</th>
                </tr>
              </thead>
              <tbody>
                {cylinders.map((c) => (
                  <tr key={c.id}>
                    <td>{productName(c.productId as string)}</td>
                    <td>{(c.serialNumber as string) ?? "—"}</td>
                    <td>{CYLINDER_STATUS_LABELS[c.status as string] ?? (c.status as string)}</td>
                    <td>{c.ownerType === "OWN" ? "Próprio" : "De terceiros"}</td>
                    <td>
                      {c.currentCustomerId
                        ? customerName(c.currentCustomerId as string)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </AppShell>
  );
}
