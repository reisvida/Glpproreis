"use client";

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { useEffect, useState } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import { getDb } from "../../lib/firebaseClient";
import { formatBRL, formatDate, toDate } from "../../lib/format";
import type { Sale } from "../../lib/types";

// Pedidos — do recebimento até a entrega. Cada linha mostra o que a venda
// rendeu de verdade: valor, taxa do cartão aplicada, valor líquido recebido
// e lucro líquido. Exemplo: custo R$ 90,00, venda R$ 105,00, taxa R$ 5,00
// → lucro líquido R$ 10,00. A taxa sempre subtrai, nunca soma.
export default function PedidosPage() {
  const { profile } = useAuth();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!profile) return;
    const salesQuery = query(
      collection(getDb(), "sales"),
      where("companyId", "==", profile.companyId),
      orderBy("createdAt", "desc"),
      limit(100),
    );
    getDocs(salesQuery)
      .then((snapshot) => {
        setSales(
          snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<Sale, "id">) })),
        );
      })
      .catch(() => setError("Não foi possível carregar os pedidos. Tente novamente."))
      .finally(() => setLoading(false));
  }, [profile]);

  return (
    <AppShell>
      <h1>Pedidos</h1>
      <p className="muted">
        Pedidos do recebimento até a entrega. A criação de pedidos pelo
        atendimento chega na Fase 3; aqui você acompanha os pedidos reais.
      </p>
      {loading ? (
        <p>Carregando…</p>
      ) : error ? (
        <p className="error">{error}</p>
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
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AppShell>
  );
}
