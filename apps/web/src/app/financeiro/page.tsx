"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Financeiro"
        description="Contas a pagar e receber, fluxo de caixa, acerto de contas e conciliação bancária. Faturamento não é lucro."
        phaseNote="Fase 5 — contas a pagar e receber, fluxo de caixa, resultado operacional (receita bruta − descontos − custo − taxas de cartão − despesas) e conciliação bancária."
      />
    </AppShell>
  );
}
