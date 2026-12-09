"use client";

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import { getDb } from "../../lib/firebaseClient";
import { formatBRL, formatDate, toDate } from "../../lib/format";
import type { Sale } from "../../lib/types";

type Period = "today" | "7d" | "30d" | "month";

const PERIOD_LABELS: Record<Period, string> = {
  today: "Hoje",
  "7d": "Últimos 7 dias",
  "30d": "Últimos 30 dias",
  month: "Mês atual",
};

function periodStart(period: Period): Date {
  const now = new Date();
  const start = new Date(now);
  if (period === "today") {
    start.setHours(0, 0, 0, 0);
  } else if (period === "7d") {
    start.setDate(now.getDate() - 7);
  } else if (period === "30d") {
    start.setDate(now.getDate() - 30);
  } else {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  }
  return start;
}

// Dashboard gerencial — lê SOMENTE dados reais do Firestore.
// Sem registros, mostra estado vazio. Nunca inventa totais.
// Faturamento e lucro líquido aparecem lado a lado: faturamento não é lucro.
export default function DashboardPage() {
  const { profile } = useAuth();
  const [period, setPeriod] = useState<Period>("today");
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!profile) return;
    setLoading(true);
    setError("");
    const salesQuery = query(
      collection(getDb(), "sales"),
      where("companyId", "==", profile.companyId),
      orderBy("createdAt", "desc"),
      limit(200),
    );
    getDocs(salesQuery)
      .then((snapshot) => {
        setSales(
          snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<Sale, "id">) })),
        );
      })
      .catch(() => setError("Não foi possível carregar as vendas. Tente novamente."))
      .finally(() => setLoading(false));
  }, [profile]);

  const filtered = useMemo(() => {
    const start = periodStart(period);
    return sales.filter((sale) => {
      const created = toDate(sale.createdAt);
      return sale.status === "CONFIRMED" && created !== null && created >= start;
    });
  }, [sales, period]);

  const totals = useMemo(() => {
    const revenue = filtered.reduce((sum, s) => sum + s.totalCents, 0);
    const netProfit = filtered.reduce((sum, s) => sum + (s.netProfitCents ?? 0), 0);
    const grossProfit = filtered.reduce((sum, s) => sum + (s.grossProfitCents ?? 0), 0);
    const cardFees = filtered.reduce((sum, s) => sum + (s.cardFeesCents ?? 0), 0);
    const cost = filtered.reduce((sum, s) => sum + (s.costCents ?? 0), 0);
    return {
      revenue,
      netProfit,
      grossProfit,
      cardFees,
      cost,
      count: filtered.length,
      ticket: filtered.length > 0 ? Math.round(revenue / filtered.length) : 0,
    };
  }, [filtered]);

  const pendingCount = useMemo(
    () => sales.filter((s) => s.status === "DRAFT").length,
    [sales],
  );

  return (
    <AppShell>
      <h1>Dashboard</h1>
      <p className="muted">
        Indicadores calculados a partir dos pedidos confirmados no período.
      </p>
      <div className="filters">
        {(Object.keys(PERIOD_LABELS) as Period[]).map((key) => (
          <button
            key={key}
            type="button"
            className={`button-ghost ${period === key ? "active" : ""}`}
            onClick={() => setPeriod(key)}
          >
            {PERIOD_LABELS[key]}
          </button>
        ))}
      </div>
      {loading ? (
        <p>Carregando…</p>
      ) : error ? (
        <p className="error">{error}</p>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <p>
            Nenhum pedido confirmado neste período. Os indicadores aparecem aqui
            quando houver vendas reais.
          </p>
        </div>
      ) : (
        <>
          <div className="kpis">
            <div className="kpi">
              <span>Faturamento do período</span>
              <strong>{formatBRL(totals.revenue)}</strong>
            </div>
            <div className="kpi">
              <span>Lucro líquido (após custo e taxas)</span>
              <strong className={totals.netProfit >= 0 ? "positive" : "negative"}>
                {formatBRL(totals.netProfit)}
              </strong>
            </div>
            <div className="kpi">
              <span>Lucro bruto</span>
              <strong>{formatBRL(totals.grossProfit)}</strong>
            </div>
            <div className="kpi">
              <span>Custo dos produtos vendidos</span>
              <strong>{formatBRL(totals.cost)}</strong>
            </div>
            <div className="kpi">
              <span>Taxas de cartão</span>
              <strong>{formatBRL(totals.cardFees)}</strong>
            </div>
            <div className="kpi">
              <span>Total de vendas</span>
              <strong>{totals.count}</strong>
            </div>
            <div className="kpi">
              <span>Ticket médio</span>
              <strong>{formatBRL(totals.ticket)}</strong>
            </div>
            <div className="kpi">
              <span>Pedidos pendentes</span>
              <strong>{pendingCount}</strong>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Data</th>
                <th>Total</th>
                <th>Custo</th>
                <th>Taxa do cartão</th>
                <th>Lucro líquido</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((sale) => (
                <tr key={sale.id}>
                  <td>{sale.saleNumber}</td>
                  <td>{formatDate(toDate(sale.createdAt))}</td>
                  <td>{formatBRL(sale.totalCents)}</td>
                  <td>{formatBRL(sale.costCents ?? 0)}</td>
                  <td>{formatBRL(sale.cardFeesCents ?? 0)}</td>
                  <td>{formatBRL(sale.netProfitCents ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </AppShell>
  );
}
