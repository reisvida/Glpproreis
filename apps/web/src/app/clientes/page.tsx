"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Clientes"
        description="Cadastro completo, residencial e comercial, com histórico, frequência e ticket médio."
        phaseNote="Fase 4 — cadastro PF/PJ, histórico de compras, frequência, última compra, ticket médio, clientes ativos/inativos e lembretes de recompra configuráveis."
      />
    </AppShell>
  );
}
