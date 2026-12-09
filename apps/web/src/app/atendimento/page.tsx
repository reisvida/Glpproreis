"use client";

import {
  addDoc,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import { getDb } from "../../lib/firebaseClient";
import { formatBRL, formatDate, toDate } from "../../lib/format";
import type { Customer, Sale } from "../../lib/types";

// Atendimento — identificação de chamadas (BINA).
// Digite o telefone que tocou: o cliente é aberto pelo número, com
// histórico de pedidos. A chamada fica registrada em call_logs e, se o
// número for novo, o cliente pode ser cadastrado na hora. Atendimento por
// telefone e WhatsApp; o pedido rápido sai daqui para Pedidos.
export default function AtendimentoPage() {
  const { profile } = useAuth();
  const [phone, setPhone] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<"RESIDENTIAL" | "COMMERCIAL">(
    "RESIDENTIAL",
  );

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
      // Registra a chamada (BINA): o registro nunca altera o cadastro
      // do cliente sozinho.
      await addDoc(collection(getDb(), "call_logs"), {
        companyId: profile.companyId,
        phoneNumber: phone.trim(),
        customerId: found.length > 0 ? found[0].id : null,
        direction: "INBOUND",
        channel: "PHONE",
        attendantId: profile.id,
        notes: null,
        createdAt: serverTimestamp(),
      });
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

  async function handleNewCustomer(event: FormEvent) {
    event.preventDefault();
    if (!profile || !newName.trim()) return;
    setError("");
    setLoading(true);
    try {
      const ref = await addDoc(collection(getDb(), "customers"), {
        companyId: profile.companyId,
        branchId: profile.branchId,
        personType: "PF",
        kind: newKind,
        name: newName.trim(),
        tradeName: null,
        phone: phone.trim(),
        email: null,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCustomers([
        {
          id: ref.id,
          name: newName.trim(),
          tradeName: null,
          kind: newKind,
          personType: "PF",
          phone: phone.trim(),
          email: null,
        },
      ]);
      setSales([]);
      setNewName("");
    } catch {
      setError("Não foi possível cadastrar o cliente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell>
      <h1>Atendimento</h1>
      <p className="muted">
        Ao tocar o telefone, busque pelo número: o cliente abre com histórico
        e últimos pedidos. A chamada é registrada e, se o número for novo, o
        cliente pode ser cadastrado na hora. O pedido rápido sai daqui.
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
        <div className="card">
          <p>Nenhum cliente com esse telefone. Cadastre-o agora:</p>
          <form onSubmit={handleNewCustomer}>
            <label htmlFor="new-name">Nome do cliente</label>
            <input
              id="new-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nome de quem ligou"
              required
            />
            <label htmlFor="new-kind">Tipo</label>
            <select
              id="new-kind"
              value={newKind}
              onChange={(e) =>
                setNewKind(e.target.value as "RESIDENTIAL" | "COMMERCIAL")
              }
            >
              <option value="RESIDENTIAL">Residencial</option>
              <option value="COMMERCIAL">Comercial</option>
            </select>
            <p>
              <button type="submit" className="button" disabled={loading}>
                Cadastrar cliente
              </button>
            </p>
          </form>
        </div>
      )}
      {customers.map((customer) => (
        <div key={customer.id} className="card">
          <h2>{customer.name}</h2>
          <p>
            {customer.kind === "RESIDENTIAL" ? "Residencial" : "Comercial"} ·{" "}
            {customer.phone ?? "sem telefone"}
          </p>
          <p>
            <Link href={`/pedidos?customer=${customer.id}`}>
              <button type="button" className="button">
                Novo pedido para este cliente
              </button>
            </Link>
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
