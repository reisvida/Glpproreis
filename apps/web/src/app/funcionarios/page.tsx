"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Funcionários"
        description="Usuários do sistema, perfis e permissões."
        phaseNote="Fase 1 — perfis e papéis (OWNER, MANAGER, CASHIER, STOCK, SALESPERSON, DRIVER) definidos pelo backend. A gestão completa de usuários chega na Fase 7."
      />
    </AppShell>
  );
}
