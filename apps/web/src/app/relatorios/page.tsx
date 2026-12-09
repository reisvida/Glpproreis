"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Relatórios"
        description="Mais de 70 relatórios gerenciais: vendas, estoque, vasilhames, financeiro, entregas e clientes."
        phaseNote="Fase 7 — relatórios por período, produto, funcionário, bairro, residencial/comercial, com exportação PDF/CSV/XLSX."
      />
    </AppShell>
  );
}
