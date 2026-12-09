"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Caixa"
        description="Abertura, entradas, saídas, sangrias, reforços e fechamento com conferência."
        phaseNote="Fase 3 — abertura, movimentações, fechamento com conferência e diferença registrada. Caixa fechado não recebe movimentações."
      />
    </AppShell>
  );
}
