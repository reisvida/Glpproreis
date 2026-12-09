"use client";

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import { getDb } from "../../lib/firebaseClient";
import { formatBRL, formatDate, toDate } from "../../lib/format";
import type { Customer, Sale } from "../../lib/types";

// Atendimento — identificação de chamadas (BINA).
// Digite o telefone que tocou: o cliente é aberto pelo número, com
// histórico de pedidos. Atendimento por telefone e WhatsApp.
export default function AtendimentoPage() {
  const { profile } = useAuth();
  const [phone, setPhone] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSearch(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 8) {
      setError("Digite o telefone completo, com DDD.");
      return;
    }
    setError("");
    setLoading(true);
    setSearched(true);
    try {
      const customerQuery = query(
        collection(getDb(), "customers"),
        where("companyId", "==", profile.companyId),
        where("phone", "==", phone.trim()),
        limit(5),
      );
      const customerSnap = await getDocs(customerQuery);
      const found = customerSnap.docs.map(
        (doc) => ({ id: doc.id, ...(doc.data() as Omit<Customer, "id">) }),
      );
      setCustomers(found);
      if (found.length > 0) {
        const salesQuery = query(
          collection(getDb(), "sales"),
          where("companyId", "==", profile.companyId),
          where("customerId", "==", found[0].id),
          orderBy("createdAt", "desc"),
          limit(10),
        );
        const salesSnap = await getDocs(salesQuery);
        setSales(
          salesSnap.docs.map(
            (doc) => ({ id: doc.id, ...(doc.data() as Omit<Sale, "id">) }),
          ),
        );
      } else {
        setSales([]);
      }
    } catch {
      setError("Não foi possível buscar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell>
      <h1>Atendimento</h1>
      <p className="muted">
        Ao tocar o telefone, busque pelo número: o cliente abre com histórico
        e últimos pedidos. O pedido rápido e o cadastro de cliente novo chegam
        na Fase 3.
      </p>
      <form onSubmit={handleSearch}>
        <label htmlFor="phone">Telefone que ligou (com DDD)</label>
        <input
          id="phone"
          type="tel"
          placeholder="(24) 99999-9999"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          required
        />
        <p>
          <button type="submit" className="button" disabled={loading}>
            {loading ? "Buscando…" : "Buscar cliente"}
          </button>
        </p>
      </form>
      {error && <p className="error">{error}</p>}
      {searched && !loading && customers.length === 0 && (
        <div className="empty">
          <p>Nenhum cliente com esse telefone. Cadastre-o na Fase 3 ou em Clientes.</p>
        </div>
      )}
      {customers.map((customer) => (
        <div key={customer.id} className="card">
          <h2>{customer.name}</h2>
          <p>
            {customer.kind === "RESIDENTIAL" ? "Residencial" : "Comercial"} ·{" "}
            {customer.phone ?? "sem telefone"}
          </p>
          <h3>Últimos pedidos</h3>
          {sales.length === 0 ? (
            <p className="muted">Nenhum pedido registrado para este cliente.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Data</th>
                  <th>Total</th>
                  <th>Lucro líquido</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((sale) => (
                  <tr key={sale.id}>
                    <td>{sale.saleNumber}</td>
                    <td>{formatDate(toDate(sale.createdAt))}</td>
                    <td>{formatBRL(sale.totalCents)}</td>
                    <td>{formatBRL(sale.netProfitCents ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </AppShell>
  );
}
