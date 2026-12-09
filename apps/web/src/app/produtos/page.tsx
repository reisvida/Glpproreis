"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Produtos"
        description="GLP P13, P20, P45, reguladores, mangueiras, kits e acessórios, com custo, preço e estoque mínimo."
        phaseNote="Fase 2 — cadastro de produtos, SKU, código de barras, custo de aquisição atualizado na entrada, preço e estoque mínimo."
      />
    </AppShell>
  );
}
