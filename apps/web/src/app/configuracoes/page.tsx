"use client";

import {
  collection,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { useEffect, useState, type FormEvent } from "react";
import AppShell from "../../components/AppShell";
import { useAuth } from "../../lib/auth";
import { DEFAULT_CARD_FEE_CENTS, type FeeConfig } from "../../lib/fees";
import { getDb, getFirebaseApp } from "../../lib/firebaseClient";
import { formatBRL, parseBRLToCents } from "../../lib/format";

// Configurações — taxas de cartão/maquininha.
// Padrão: R$ 5,00 fixos por pagamento no cartão (débito/crédito).
// Só OWNER/MANAGER altera. A mudança vale só para as vendas novas:
// a taxa aplicada é congelada em cada pagamento e vendas antigas nunca
// são recalculadas.
export default function ConfiguracoesPage() {
  const { profile } = useAuth();
  const canEdit = profile?.role === "OWNER" || profile?.role === "MANAGER";
  const [debitFee, setDebitFee] = useState("5,00");
  const [creditFee, setCreditFee] = useState("5,00");
  const [debitPercent, setDebitPercent] = useState("0");
  const [creditPercent, setCreditPercent] = useState("0");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!profile) return;
    const feesQuery = query(
      collection(getDb(), "payment_fees"),
      where("companyId", "==", profile.companyId),
      where("active", "==", true),
    );
    getDocs(feesQuery)
      .then((snapshot) => {
        snapshot.docs.forEach((doc) => {
          const fee = doc.data() as FeeConfig;
          const fixed = formatBRL(fee.feeFixedCents).replace("R$", "").trim();
          if (fee.method === "DEBIT") {
            setDebitFee(fixed);
            setDebitPercent(String(fee.feePercent));
          }
          if (fee.method === "CREDIT") {
            setCreditFee(fixed);
            setCreditPercent(String(fee.feePercent));
          }
        });
      })
      .catch(() => setError("Não foi possível carregar as taxas atuais."))
      .finally(() => setLoading(false));
  }, [profile]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    setError("");
    setSaving(true);
    try {
      const setPaymentFee = httpsCallable(getFunctions(getFirebaseApp()), "setPaymentFee");
      await setPaymentFee({
        method: "DEBIT",
        brand: null,
        installments: null,
        feePercent: Number(debitPercent) || 0,
        feeFixedCents: parseBRLToCents(debitFee),
        active: true,
      });
      await setPaymentFee({
        method: "CREDIT",
        brand: null,
        installments: null,
        feePercent: Number(creditPercent) || 0,
        feeFixedCents: parseBRLToCents(creditFee),
        active: true,
      });
      setMessage(
        "Taxas salvas. Valem só para as vendas novas — as vendas antigas não mudam.",
      );
    } catch {
      setError("Não foi possível salvar as taxas. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <h1>Configurações</h1>
      <p className="muted">Empresa, taxas de cartão e preferências do sistema.</p>

      <div className="card">
        <h2>Taxa do cartão (maquininha)</h2>
        <p>
          Taxa padrão: <strong>{formatBRL(DEFAULT_CARD_FEE_CENTS)}</strong> fixos
          por pagamento no cartão. Exemplo: gás de R$ 90,00 vendido por R$ 105,00,
          taxa de R$ 5,00 → lucro líquido de R$ 10,00. A taxa sempre subtrai do
          lucro, nunca soma.
        </p>
        {loading ? (
          <p>Carregando…</p>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="form-row">
              <div>
                <label htmlFor="debitFee">Débito — valor fixo (R$)</label>
                <input
                  id="debitFee"
                  inputMode="decimal"
                  value={debitFee}
                  onChange={(event) => setDebitFee(event.target.value)}
                  disabled={!canEdit}
                />
              </div>
              <div>
                <label htmlFor="debitPercent">Débito — percentual (%)</label>
                <input
                  id="debitPercent"
                  inputMode="decimal"
                  value={debitPercent}
                  onChange={(event) => setDebitPercent(event.target.value)}
                  disabled={!canEdit}
                />
              </div>
              <div>
                <label htmlFor="creditFee">Crédito — valor fixo (R$)</label>
                <input
                  id="creditFee"
                  inputMode="decimal"
                  value={creditFee}
                  onChange={(event) => setCreditFee(event.target.value)}
                  disabled={!canEdit}
                />
              </div>
              <div>
                <label htmlFor="creditPercent">Crédito — percentual (%)</label>
                <input
                  id="creditPercent"
                  inputMode="decimal"
                  value={creditPercent}
                  onChange={(event) => setCreditPercent(event.target.value)}
                  disabled={!canEdit}
                />
              </div>
            </div>
            {error && <p className="error">{error}</p>}
            {message && <p>{message}</p>}
            {canEdit ? (
              <p>
                <button type="submit" className="button" disabled={saving}>
                  {saving ? "Salvando…" : "Salvar taxas"}
                </button>
              </p>
            ) : (
              <p className="muted">
                Só o proprietário ou o gerente pode alterar as taxas.
              </p>
            )}
          </form>
        )}
      </div>

      <div className="card">
        <h2>Dados fiscais</h2>
        <p>
          CNPJ, inscrição estadual, regime tributário, CNAE e certificado digital
          só são pedidos na Fase 6, na integração fiscal. Nada é emitido em
          produção antes da configuração fiscal estar validada.
        </p>
      </div>
    </AppShell>
  );
}
