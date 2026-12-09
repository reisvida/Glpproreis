"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Fornecedores"
        description="Cadastro de fornecedores com CNPJ, telefone, e-mail e contato."
        phaseNote="Fase 5 — cadastro de fornecedores e histórico de compras por fornecedor."
      />
    </AppShell>
  );
}
