"use client";

import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import {
  listCompanyDocs,
  type CustomerDoc,
  type Doc,
  type ProductDoc,
} from "../../lib/data";
import { getDb } from "../../lib/firebaseClient";
import { formatBRL, formatDate, toDate } from "../../lib/format";
import type { Sale } from "../../lib/types";

// Fase 4 — CRM / Clientes: cadastro PF/PJ, residencial/comercial,
// múltiplos endereços, histórico de compras, frequência, última compra,
// ticket médio, clientes ativos/inativos e Vale Gás por cliente.
// Lembrete de recompra: a tela mostra há quantos dias o cliente não
// compra; o intervalo é decisão do atendente, sem número universal assumido.
export default function ClientesPage() {
  const { profile } = useAuth();
  const [customers, setCustomers] = useState<CustomerDoc[]>([]);
  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<CustomerDoc | null>(null);
  const [addresses, setAddresses] = useState<Doc[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [vouchers, setVouchers] = useState<Doc[]>([]);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [personType, setPersonType] = useState<"PF" | "PJ">("PF");
  const [kind, setKind] = useState<"RESIDENTIAL" | "COMMERCIAL">("RESIDENTIAL");
  const [tradeName, setTradeName] = useState("");

  const [aStreet, setAStreet] = useState("");
  const [aNumber, setANumber] = useState("");
  const [aNeighborhood, setANeighborhood] = useState("");
  const [aCity, setACity] = useState("Barra Mansa");
  const [aZip, setAZip] = useState("");

  const [vCode, setVCode] = useState("");
  const [vProduct, setVProduct] = useState("");
  const [vQty, setVQty] = useState("1");

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      const [custs, prods] = await Promise.all([
        listCompanyDocs("customers", profile.companyId),
        listCompanyDocs("products", profile.companyId),
      ]);
      setCustomers(custs as CustomerDoc[]);
      setProducts(prods as ProductDoc[]);
      if (prods.length > 0 && !vProduct) setVProduct(prods[0].id);
    } catch {
      setError("Não foi possível carregar os clientes. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(customer: CustomerDoc) {
    if (!profile) return;
    try {
      const [addrs, salesSnap, vouch] = await Promise.all([
        getDocs(
          query(
            collection(getDb(), "customer_addresses"),
            where("customerId", "==", customer.id),
            limit(20),
          ),
        ),
        getDocs(
          query(
            collection(getDb(), "sales"),
            where("companyId", "==", profile.companyId),
            where("customerId", "==", customer.id),
            orderBy("createdAt", "desc"),
            limit(10),
          ),
        ),
        getDocs(
          query(
            collection(getDb(), "gas_vouchers"),
            where("companyId", "==", profile.companyId),
            where("customerId", "==", customer.id),
            orderBy("createdAt", "desc"),
            limit(20),
          ),
        ),
      ]);
      setAddresses(
        addrs.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as Doc),
      );
      setSales(
        salesSnap.docs.map(
          (d) => ({ id: d.id, ...(d.data() as Omit<Sale, "id">) }),
        ),
      );
      setVouchers(
        vouch.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as Doc),
      );
    } catch {
      setError("Não foi possível carregar o detalhe do cliente.");
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(term) ||
        (c.phone ?? "").replace(/\D/g, "").includes(term.replace(/\D/g, "")),
    );
  }, [customers, search]);

  const stats = useMemo(() => {
    if (sales.length === 0) return null;
    const confirmed = sales.filter((s) => s.status === "CONFIRMED");
    const total = confirmed.reduce((sum, s) => sum + s.totalCents, 0);
    const last = toDate(confirmed[0]?.createdAt ?? null);
    const daysSince = last
      ? Math.floor((Date.now() - last.getTime()) / 86400000)
      : null;
    return {
      count: confirmed.length,
      total,
      ticket: confirmed.length > 0 ? Math.round(total / confirmed.length) : 0,
      last,
      daysSince,
    };
  }, [sales]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    setError("");
    setSaving(true);
    try {
      await addDoc(collection(getDb(), "customers"), {
        companyId: profile.companyId,
        branchId: profile.branchId,
        personType,
        kind,
        name: name.trim(),
        tradeName: tradeName.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMessage("Cliente cadastrado.");
      setName("");
      setPhone("");
      setEmail("");
      setTradeName("");
      await load();
    } catch {
      setError("Não foi possível cadastrar o cliente.");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddress(event: FormEvent) {
    event.preventDefault();
    if (!profile || !selected) return;
    setError("");
    try {
      await addDoc(collection(getDb(), "customer_addresses"), {
        customerId: selected.id,
        companyId: profile.companyId,
        label: null,
        street: aStreet,
        number: aNumber || null,
        complement: null,
        neighborhood: aNeighborhood || null,
        city: aCity,
        state: "RJ",
        zipCode: aZip || null,
        isDefault: addresses.length === 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMessage("Endereço adicionado.");
      setAStreet("");
      setANumber("");
      setANeighborhood("");
      setAZip("");
      await loadDetail(selected);
    } catch {
      setError("Não foi possível adicionar o endereço.");
    }
  }

  async function handleVoucher(event: FormEvent) {
    event.preventDefault();
    if (!profile || !selected) return;
    setError("");
    try {
      await addDoc(collection(getDb(), "gas_vouchers"), {
        companyId: profile.companyId,
        customerId: selected.id,
        code: vCode.trim().toUpperCase(),
        productId: vProduct,
        quantity: Number(vQty) || 1,
        status: "ISSUED",
        issuedAt: serverTimestamp(),
        redeemedAt: null,
        redeemedSaleId: null,
        expiresAt: null,
        createdBy: profile.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMessage("Vale Gás emitido.");
      setVCode("");
      await loadDetail(selected);
    } catch {
      setError("Não foi possível emitir o vale. Verifique se o código já existe.");
    }
  }

  async function toggleActive(customer: CustomerDoc) {
    try {
      await updateDoc(doc(getDb(), "customers", customer.id), {
        active: !customer.active,
      });
      await load();
      if (selected?.id === customer.id) {
        setSelected({ ...customer, active: !customer.active });
      }
    } catch {
      setError("Não foi possível alterar o cliente.");
    }
  }

  return (
    <AppShell>
      <h1>Clientes</h1>
      <p className="muted">
        Cadastro PF/PJ, residencial e comercial, com histórico, frequência,
        ticket médio e Vale Gás.
      </p>
      {error && <p className="error">{error}</p>}
      {message && <p>{message}</p>}

      <div className="card">
        <h2>Novo cliente</h2>
        <form onSubmit={handleCreate}>
          <div className="form-row">
            <div>
              <label htmlFor="cl-name">Nome / Razão social</label>
              <input
                id="cl-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="cl-phone">Telefone</label>
              <input
                id="cl-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(24) 99999-9999"
              />
            </div>
            <div>
              <label htmlFor="cl-email">E-mail</label>
              <input
                id="cl-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="cl-pt">Tipo</label>
              <select
                id="cl-pt"
                value={personType}
                onChange={(e) => setPersonType(e.target.value as "PF" | "PJ")}
              >
                <option value="PF">Pessoa física</option>
                <option value="PJ">Pessoa jurídica</option>
              </select>
            </div>
            <div>
              <label htmlFor="cl-kind">Perfil</label>
              <select
                id="cl-kind"
                value={kind}
                onChange={(e) =>
                  setKind(e.target.value as "RESIDENTIAL" | "COMMERCIAL")
                }
              >
                <option value="RESIDENTIAL">Residencial</option>
                <option value="COMMERCIAL">Comercial</option>
              </select>
            </div>
            <div>
              <label htmlFor="cl-trade">Nome fantasia</label>
              <input
                id="cl-trade"
                value={tradeName}
                onChange={(e) => setTradeName(e.target.value)}
              />
            </div>
          </div>
          <p>
            <button type="submit" className="button" disabled={saving}>
              {saving ? "Cadastrando…" : "Cadastrar cliente"}
            </button>
          </p>
        </form>
      </div>

      <label htmlFor="cl-search">Buscar por nome ou telefone</label>
      <input
        id="cl-search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Digite o nome ou o telefone"
      />

      {loading ? (
        <p>Carregando…</p>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <p>Nenhum cliente encontrado.</p>
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Tipo</th>
              <th>Telefone</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>
                  {c.kind === "RESIDENTIAL" ? "Residencial" : "Comercial"} ·{" "}
                  {c.personType}
                </td>
                <td>{c.phone ?? "—"}</td>
                <td>{c.active ? "Ativo" : "Inativo"}</td>
                <td>
                  <button
                    type="button"
                    className="button-ghost"
                    onClick={() => {
                      setSelected(c);
                      setAddresses([]);
                      setSales([]);
                      setVouchers([]);
                      void loadDetail(c);
                    }}
                  >
                    Detalhes
                  </button>{" "}
                  <button
                    type="button"
                    className="button-ghost"
                    onClick={() => void toggleActive(c)}
                  >
                    {c.active ? "Desativar" : "Ativar"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {selected && (
        <div className="card" style={{ maxWidth: "900px" }}>
          <h2>{selected.name}</h2>
          {stats && (
            <div className="kpis">
              <div className="kpi">
                <span>Pedidos confirmados</span>
                <strong>{stats.count}</strong>
              </div>
              <div className="kpi">
                <span>Ticket médio</span>
                <strong>{formatBRL(stats.ticket)}</strong>
              </div>
              <div className="kpi">
                <span>Última compra</span>
                <strong>{formatDate(stats.last)}</strong>
              </div>
              <div className="kpi">
                <span>Dias sem comprar</span>
                <strong>{stats.daysSince ?? "—"}</strong>
              </div>
            </div>
          )}
          {!stats && <p className="muted">Sem pedidos registrados ainda.</p>}
          {stats && stats.daysSince !== null && stats.daysSince > 60 && (
            <p className="error">
              Cliente inativo: sem comprar há mais de 60 dias. Vale ligar para
              oferecer gás.
            </p>
          )}

          <h3>Endereços</h3>
          {addresses.length === 0 ? (
            <p className="muted">Nenhum endereço cadastrado.</p>
          ) : (
            <ul>
              {addresses.map((a) => (
                <li key={a.id}>
                  {(a.street as string) ?? ""}, {(a.number as string) ?? ""} —{" "}
                  {(a.neighborhood as string) ?? ""}, {(a.city as string) ?? ""}
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={handleAddress}>
            <div className="form-row">
              <div>
                <label htmlFor="a-street">Rua</label>
                <input
                  id="a-street"
                  value={aStreet}
                  onChange={(e) => setAStreet(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="a-number">Número</label>
                <input
                  id="a-number"
                  value={aNumber}
                  onChange={(e) => setANumber(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="a-neigh">Bairro</label>
                <input
                  id="a-neigh"
                  value={aNeighborhood}
                  onChange={(e) => setANeighborhood(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="a-zip">CEP</label>
                <input
                  id="a-zip"
                  value={aZip}
                  onChange={(e) => setAZip(e.target.value)}
                />
              </div>
            </div>
            <p>
              <button type="submit" className="button-ghost">
                Adicionar endereço
              </button>
            </p>
          </form>

          <h3>Vale Gás</h3>
          {vouchers.length === 0 ? (
            <p className="muted">Nenhum vale emitido para este cliente.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Produto</th>
                  <th>Qtd.</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {vouchers.map((v) => (
                  <tr key={v.id}>
                    <td>{v.code as string}</td>
                    <td>
                      {products.find((p) => p.id === v.productId)?.name ??
                        (v.productId as string)}
                    </td>
                    <td>{v.quantity as number}</td>
                    <td>{v.status as string}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <form onSubmit={handleVoucher}>
            <div className="form-row">
              <div>
                <label htmlFor="v-code">Código do vale</label>
                <input
                  id="v-code"
                  value={vCode}
                  onChange={(e) => setVCode(e.target.value)}
                  placeholder="Ex.: VALE-1001"
                  required
                />
              </div>
              <div>
                <label htmlFor="v-product">Produto</label>
                <select
                  id="v-product"
                  value={vProduct}
                  onChange={(e) => setVProduct(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="v-qty">Quantidade</label>
                <input
                  id="v-qty"
                  inputMode="numeric"
                  value={vQty}
                  onChange={(e) => setVQty(e.target.value)}
                />
              </div>
            </div>
            <p>
              <button type="submit" className="button-ghost">
                Emitir Vale Gás
              </button>
            </p>
          </form>

          <h3>Últimos pedidos</h3>
          {sales.length === 0 ? (
            <p className="muted">Nenhum pedido registrado.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Data</th>
                  <th>Status</th>
                  <th>Total</th>
                  <th>Lucro líquido</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td>{s.saleNumber}</td>
                    <td>{formatDate(toDate(s.createdAt))}</td>
                    <td>{s.status}</td>
                    <td>{formatBRL(s.totalCents)}</td>
                    <td>{formatBRL(s.netProfitCents ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </AppShell>
  );
}
