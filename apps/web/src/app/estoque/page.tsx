"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Estoque"
        description="Botijões cheios, vazios, danificados, em manutenção, com clientes, com fornecedores, próprios e de terceiros; comodato."
        phaseNote="Fase 2 — entradas, saídas, devoluções, ajustes e inventário, sempre com movimentação auditável. Nenhuma alteração direta de saldo."
      />
    </AppShell>
  );
}
