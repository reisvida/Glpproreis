"use client";

import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import { callFn, listCompanyDocs, type Doc } from "../../lib/data";
import { getDb } from "../../lib/firebaseClient";
import { formatBRL, formatDateTime, parseBRLToCents, toDate } from "../../lib/format";

// Fase 3 — Caixa: abertura, entradas/saídas, sangria, reforço e
// fechamento com conferência e diferença. Abertura e fechamento são
// Cloud Functions transacionais; caixa fechado não recebe movimentações.
const KIND_LABELS: Record<string, string> = {
  IN: "Entrada",
  OUT: "Saída",
  WITHDRAWAL: "Sangria",
  REINFORCEMENT: "Reforço",
};

export default function CaixaPage() {
  const { profile } = useAuth();
  const [registers, setRegisters] = useState<Doc[]>([]);
  const [movements, setMovements] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [opening, setOpening] = useState("0,00");
  const [closing, setClosing] = useState("");
  const [mKind, setMKind] = useState("IN");
  const [mAmount, setMAmount] = useState("");
  const [mDescription, setMDescription] = useState("");

  const openRegister = useMemo(
    () => registers.find((r) => r.status === "OPEN"),
    [registers],
  );

  async function load() {
    if (!profile) return;
    setLoading(true);
    try {
      const regs = await listCompanyDocs("cash_registers", profile.companyId);
      setRegisters(regs);
      const open = regs.find((r) => r.status === "OPEN");
      if (open) {
        setMovements(
          await listCompanyDocs("cash_movements", profile.companyId, [], 100).then(
            (all) => all.filter((m) => m.cashRegisterId === open.id),
          ),
        );
      } else {
        setMovements([]);
      }
    } catch {
      setError("Não foi possível carregar o caixa. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  const expected = useMemo(() => {
    if (!openRegister) return 0;
    let total = (openRegister.openingBalanceCents as number) ?? 0;
    for (const m of movements) {
      const amount = (m.amountCents as number) ?? 0;
      total += m.kind === "IN" || m.kind === "REINFORCEMENT" ? amount : -amount;
    }
    return total;
  }, [openRegister, movements]);

  async function handleOpen(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    setError("");
    setSaving(true);
    try {
      await callFn("openCashRegister", {
        branchId: profile.branchId,
        openingBalanceCents: parseBRLToCents(opening),
      });
      setMessage("Caixa aberto.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível abrir o caixa.");
    } finally {
      setSaving(false);
    }
  }

  async function handleMovement(event: FormEvent) {
    event.preventDefault();
    if (!profile || !openRegister) return;
    setError("");
    setSaving(true);
    try {
      await addDoc(collection(getDb(), "cash_movements"), {
        cashRegisterId: openRegister.id,
        companyId: profile.companyId,
        kind: mKind,
        amountCents: parseBRLToCents(mAmount),
        description: mDescription || null,
        saleId: null,
        createdBy: profile.id,
        createdAt: serverTimestamp(),
      });
      setMessage("Movimentação registrada.");
      setMAmount("");
      setMDescription("");
      await load();
    } catch {
      setError("Não foi possível registrar a movimentação.");
    } finally {
      setSaving(false);
    }
  }

  async function handleClose(event: FormEvent) {
    event.preventDefault();
    if (!openRegister) return;
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const result = await callFn<{ expectedBalanceCents: number; differenceCents: number }>(
        "closeCashRegister",
        {
          registerId: openRegister.id,
          closingBalanceCents: parseBRLToCents(closing),
        },
      );
      setMessage(
        `Caixa fechado. Esperado: ${formatBRL(result.expectedBalanceCents)} · Diferença: ${formatBRL(result.differenceCents)}.`,
      );
      setClosing("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível fechar o caixa.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <h1>Caixa</h1>
      <p className="muted">
        Abertura, entradas, saídas, sangrias, reforços e fechamento com
        conferência. Caixa fechado não recebe movimentações.
      </p>
      {error && <p className="error">{error}</p>}
      {message && <p>{message}</p>}

      {loading ? (
        <p>Carregando…</p>
      ) : openRegister ? (
        <>
          <div className="kpis">
            <div className="kpi">
              <span>Saldo de abertura</span>
              <strong>{formatBRL((openRegister.openingBalanceCents as number) ?? 0)}</strong>
            </div>
            <div className="kpi">
              <span>Saldo esperado agora</span>
              <strong>{formatBRL(expected)}</strong>
            </div>
            <div className="kpi">
              <span>Aberto em</span>
              <strong>{formatDateTime(toDate(openRegister.openedAt))}</strong>
            </div>
          </div>

          <div className="card">
            <h2>Nova movimentação</h2>
            <form onSubmit={handleMovement}>
              <div className="form-row">
                <div>
                  <label htmlFor="c-kind">Tipo</label>
                  <select
                    id="c-kind"
                    value={mKind}
                    onChange={(e) => setMKind(e.target.value)}
                  >
                    {Object.entries(KIND_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="c-amount">Valor (R$)</label>
                  <input
                    id="c-amount"
                    inputMode="decimal"
                    value={mAmount}
                    onChange={(e) => setMAmount(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="c-desc">Descrição</label>
                  <input
                    id="c-desc"
                    value={mDescription}
                    onChange={(e) => setMDescription(e.target.value)}
                    placeholder="Ex.: sangria para o cofre"
                  />
                </div>
              </div>
              <p>
                <button type="submit" className="button" disabled={saving}>
                  Registrar
                </button>
              </p>
            </form>
          </div>

          <h2>Movimentações do caixa aberto</h2>
          {movements.length === 0 ? (
            <p className="muted">Nenhuma movimentação neste caixa.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Tipo</th>
                  <th>Descrição</th>
                  <th>Valor</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td>{formatDateTime(toDate(m.createdAt))}</td>
                    <td>{KIND_LABELS[m.kind as string] ?? (m.kind as string)}</td>
                    <td>{(m.description as string) ?? "—"}</td>
                    <td>{formatBRL((m.amountCents as number) ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="card">
            <h2>Fechar caixa</h2>
            <p>
              Saldo esperado: <strong>{formatBRL(expected)}</strong>. Conte o
              dinheiro em mãos e informe o valor contado.
            </p>
            <form onSubmit={handleClose}>
              <label htmlFor="c-close">Valor contado (R$)</label>
              <input
                id="c-close"
                inputMode="decimal"
                value={closing}
                onChange={(e) => setClosing(e.target.value)}
                required
              />
              <p>
                <button type="submit" className="button" disabled={saving}>
                  {saving ? "Fechando…" : "Fechar caixa"}
                </button>
              </p>
            </form>
          </div>
        </>
      ) : (
        <div className="card">
          <h2>Abrir caixa</h2>
          <p>Nenhum caixa aberto nesta unidade.</p>
          <form onSubmit={handleOpen}>
            <label htmlFor="c-open">Saldo de abertura (R$)</label>
            <input
              id="c-open"
              inputMode="decimal"
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
              required
            />
            <p>
              <button type="submit" className="button" disabled={saving}>
                {saving ? "Abrindo…" : "Abrir caixa"}
              </button>
            </p>
          </form>
        </div>
      )}

      {registers.filter((r) => r.status === "CLOSED").length > 0 && (
        <>
          <h2>Caixas fechados</h2>
          <table>
            <thead>
              <tr>
                <th>Abertura</th>
                <th>Fechamento</th>
                <th>Esperado</th>
                <th>Contado</th>
                <th>Diferença</th>
              </tr>
            </thead>
            <tbody>
              {registers
                .filter((r) => r.status === "CLOSED")
                .map((r) => (
                  <tr key={r.id}>
                    <td>{formatDateTime(toDate(r.openedAt))}</td>
                    <td>{formatDateTime(toDate(r.closedAt))}</td>
                    <td>{formatBRL((r.expectedBalanceCents as number) ?? 0)}</td>
                    <td>{formatBRL((r.closingBalanceCents as number) ?? 0)}</td>
                    <td>{formatBRL((r.differenceCents as number) ?? 0)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </AppShell>
  );
}
