"use client";

import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { useEffect, useState } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import {
  DELIVERY_NEXT,
  DELIVERY_STATUS_LABELS,
  callFn,
  listCompanyDocs,
  type Doc,
} from "../../lib/data";
import { getDb } from "../../lib/firebaseClient";
import { formatDateTime, toDate } from "../../lib/format";

// Fase 4 — Entregas: central de despacho e painel do entregador.
// O entregador só vê as entregas atribuídas a ele (a regra do Firestore
// nega a leitura das demais). A mudança de status passa pela Cloud
// Function updateDeliveryStatus, que valida a transição e grava o evento.
export default function EntregasPage() {
  const { profile } = useAuth();
  const isDriver = profile?.role === "DRIVER";
  const canAssign =
    profile?.role === "OWNER" ||
    profile?.role === "MANAGER" ||
    profile?.role === "SALESPERSON" ||
    profile?.role === "CASHIER" ||
    profile?.role === "STOCK";
  const [deliveries, setDeliveries] = useState<Doc[]>([]);
  const [drivers, setDrivers] = useState<Doc[]>([]);
  const [events, setEvents] = useState<Doc[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [assignDriver, setAssignDriver] = useState("");

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      const dels = await listCompanyDocs("delivery_orders", profile.companyId);
      setDeliveries(dels);
      if (!isDriver) {
        const profs = await listCompanyDocs("profiles", profile.companyId);
        setDrivers(profs.filter((p) => p.role === "DRIVER"));
      }
    } catch {
      setError("Não foi possível carregar as entregas. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  async function loadEvents(deliveryId: string) {
    try {
      const snap = await getDocs(
        query(
          collection(getDb(), "delivery_events"),
          where("deliveryOrderId", "==", deliveryId),
          orderBy("createdAt", "desc"),
          limit(20),
        ),
      );
      setEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as Doc));
    } catch {
      setError("Não foi possível carregar os eventos da entrega.");
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  async function handleAssign(delivery: Doc) {
    if (!assignDriver) {
      setError("Escolha um entregador para atribuir.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await updateDoc(doc(getDb(), "delivery_orders", delivery.id), {
        driverId: assignDriver,
      });
      setMessage("Entregador atribuído.");
      setAssignDriver("");
      await load();
    } catch {
      setError("Não foi possível atribuir o entregador.");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatus(delivery: Doc, status: string) {
    const note = window.prompt(
      `Mudar a entrega de ${delivery.customerName} para "${DELIVERY_STATUS_LABELS[status]}"? Observação (opcional):`,
    );
    if (note === null) return;
    setError("");
    setSaving(true);
    try {
      await callFn("updateDeliveryStatus", {
        deliveryOrderId: delivery.id,
        status,
        note: note || null,
      });
      setMessage("Status da entrega atualizado.");
      await load();
      if (selectedId === delivery.id) await loadEvents(delivery.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível atualizar a entrega.");
    } finally {
      setSaving(false);
    }
  }

  const driverName = (id: string | null) =>
    drivers.find((d) => d.id === id)?.fullName ?? (id ? id : "Sem entregador");

  return (
    <AppShell>
      <h1>Entregas</h1>
      <p className="muted">
        {isDriver
          ? "Suas entregas: só as atribuídas a você aparecem aqui."
          : "Central de despacho: atribua o entregador e acompanhe cada entrega até a conclusão."}
      </p>
      {error && <p className="error">{error}</p>}
      {message && <p>{message}</p>}

      {loading ? (
        <p>Carregando…</p>
      ) : deliveries.length === 0 ? (
        <div className="empty">
          <p>
            Nenhuma entrega aguardando. As entregas nascem dos pedidos com
            entrega (Pedidos → Novo pedido).
          </p>
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Endereço</th>
              <th>Bairro</th>
              <th>Status</th>
              <th>Entregador</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {deliveries.map((d) => (
              <tr key={d.id}>
                <td>
                  {d.customerName as string}
                  <br />
                  <span className="muted">{(d.customerPhone as string) ?? ""}</span>
                </td>
                <td>{d.address as string}</td>
                <td>{(d.neighborhood as string) ?? "—"}</td>
                <td>{DELIVERY_STATUS_LABELS[d.status as string] ?? (d.status as string)}</td>
                <td>{driverName((d.driverId as string) ?? null)}</td>
                <td>
                  <button
                    type="button"
                    className="button-ghost"
                    onClick={() => {
                      setSelectedId(d.id);
                      void loadEvents(d.id);
                    }}
                  >
                    Eventos
                  </button>{" "}
                  {(DELIVERY_NEXT[d.status as string] ?? []).map((next) => (
                    <button
                      key={next}
                      type="button"
                      className="button-ghost"
                      disabled={saving}
                      onClick={() => void handleStatus(d, next)}
                    >
                      {DELIVERY_STATUS_LABELS[next]}
                    </button>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canAssign && deliveries.length > 0 && drivers.length > 0 && (
        <div className="card">
          <h2>Atribuir entregador</h2>
          <div className="form-row">
            <div>
              <label htmlFor="as-driver">Entregador</label>
              <select
                id="as-driver"
                value={assignDriver}
                onChange={(e) => setAssignDriver(e.target.value)}
              >
                <option value="">Escolha…</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {(d.fullName as string) ?? d.id}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="muted">
            Escolha a entrega na tabela e use o botão abaixo — a atribuição
            vale para a entrega selecionada em “Eventos”.
          </p>
          <p>
            <button
              type="button"
              className="button"
              disabled={!selectedId || saving}
              onClick={() => {
                const d = deliveries.find((x) => x.id === selectedId);
                if (d) void handleAssign(d);
              }}
            >
              Atribuir à entrega selecionada
            </button>
          </p>
        </div>
      )}

      {selectedId && (
        <div className="card" style={{ maxWidth: "900px" }}>
          <h2>Eventos da entrega</h2>
          {events.length === 0 ? (
            <p className="muted">Nenhum evento registrado ainda.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Evento</th>
                  <th>Observação</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td>{formatDateTime(toDate(e.createdAt))}</td>
                    <td>
                      {DELIVERY_STATUS_LABELS[e.eventType as string] ??
                        (e.eventType as string)}
                    </td>
                    <td>{(e.note as string) ?? "—"}</td>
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
