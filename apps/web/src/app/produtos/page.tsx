"use client";

import { doc, updateDoc } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import { callFn, listCompanyDocs, type ProductDoc } from "../../lib/data";
import { getDb } from "../../lib/firebaseClient";
import { formatBRL, parseBRLToCents } from "../../lib/format";

// Fase 2 — Produtos: GLP P13, P20, P45, água, reguladores, mangueiras,
// kits e acessórios. Cadastro via Cloud Function (SKU único por empresa +
// histórico de preços). O custo de aquisição só muda no recebimento de
// compra; o preço de venda fica congelado no item de cada venda.
// Margem por unidade: venda − custo; no cartão, menos a taxa de R$ 5,00.
export default function ProdutosPage() {
  const { profile } = useAuth();
  const canEdit =
    profile?.role === "OWNER" ||
    profile?.role === "MANAGER" ||
    profile?.role === "STOCK";
  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [category, setCategory] = useState("GLP");
  const [cost, setCost] = useState("90,00");
  const [sale, setSale] = useState("105,00");
  const [minStock, setMinStock] = useState("5");
  const [cylinderControlled, setCylinderControlled] = useState(true);

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      setProducts(
        (await listCompanyDocs("products", profile.companyId)) as ProductDoc[],
      );
    } catch {
      setError("Não foi possível carregar os produtos. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    setError("");
    setMessage("");
    setSaving(true);
    try {
      await callFn("createProduct", {
        name,
        sku,
        category,
        unit: "un",
        costPriceCents: parseBRLToCents(cost),
        salePriceCents: parseBRLToCents(sale),
        minStock: Number(minStock) || 0,
        cylinderControlled,
        branchId: profile.branchId,
      });
      setMessage("Produto cadastrado.");
      setName("");
      setSku("");
      setCost("90,00");
      setSale("105,00");
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Não foi possível cadastrar: ${err.message}`
          : "Não foi possível cadastrar o produto.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(product: ProductDoc) {
    try {
      await updateDoc(doc(getDb(), "products", product.id), {
        active: !product.active,
      });
      await load();
    } catch {
      setError("Não foi possível alterar o produto.");
    }
  }

  return (
    <AppShell>
      <h1>Produtos</h1>
      <p className="muted">
        GLP P13, P20, P45, água, reguladores, mangueiras, kits e acessórios —
        com custo de entrada, preço de venda e estoque mínimo.
      </p>

      {canEdit && (
        <div className="card">
          <h2>Novo produto</h2>
          <form onSubmit={handleSubmit}>
            <div className="form-row">
              <div>
                <label htmlFor="p-name">Nome</label>
                <input
                  id="p-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Gás P13 (botijão 13 kg)"
                  required
                />
              </div>
              <div>
                <label htmlFor="p-sku">SKU (único)</label>
                <input
                  id="p-sku"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="GLP-P13"
                  required
                />
              </div>
              <div>
                <label htmlFor="p-category">Categoria</label>
                <select
                  id="p-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="GLP">GLP</option>
                  <option value="Água">Água</option>
                  <option value="Acessórios">Acessórios</option>
                  <option value="Outros">Outros</option>
                </select>
              </div>
              <div>
                <label htmlFor="p-cost">Custo de entrada (R$)</label>
                <input
                  id="p-cost"
                  inputMode="decimal"
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="p-sale">Preço de venda (R$)</label>
                <input
                  id="p-sale"
                  inputMode="decimal"
                  value={sale}
                  onChange={(e) => setSale(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="p-min">Estoque mínimo (un)</label>
                <input
                  id="p-min"
                  inputMode="numeric"
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                />
              </div>
            </div>
            <label>
              <input
                type="checkbox"
                checked={cylinderControlled}
                onChange={(e) => setCylinderControlled(e.target.checked)}
                style={{ width: "auto" }}
              />{" "}
              Controlado por vasilhame (botijão)
            </label>
            {error && <p className="error">{error}</p>}
            {message && <p>{message}</p>}
            <p>
              <button type="submit" className="button" disabled={saving}>
                {saving ? "Cadastrando…" : "Cadastrar produto"}
              </button>
            </p>
          </form>
        </div>
      )}

      {loading ? (
        <p>Carregando…</p>
      ) : products.length === 0 ? (
        <div className="empty">
          <p>Nenhum produto cadastrado ainda. Cadastre o P13 para começar.</p>
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Produto</th>
              <th>SKU</th>
              <th>Custo</th>
              <th>Preço</th>
              <th>Margem bruta</th>
              <th>Líquido no cartão*</th>
              <th>Est. mín.</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name}
                  {p.cylinderControlled ? " · vasilhame" : ""}
                </td>
                <td>{p.sku}</td>
                <td>{formatBRL(p.costPriceCents)}</td>
                <td>{formatBRL(p.salePriceCents)}</td>
                <td>{formatBRL(p.salePriceCents - p.costPriceCents)}</td>
                <td>
                  {formatBRL(p.salePriceCents - p.costPriceCents - 500)}
                </td>
                <td>{p.minStock}</td>
                <td>{p.active ? "Ativo" : "Inativo"}</td>
                <td>
                  {canEdit && (
                    <button
                      type="button"
                      className="button-ghost"
                      onClick={() => void toggleActive(p)}
                    >
                      {p.active ? "Desativar" : "Ativar"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted">
        * Líquido no cartão = preço − custo − taxa de R$ 5,00. Exemplo: P13
        com custo R$ 90,00 e venda R$ 105,00 → margem R$ 15,00, líquido
        R$ 10,00 no cartão.
      </p>
    </AppShell>
  );
}
