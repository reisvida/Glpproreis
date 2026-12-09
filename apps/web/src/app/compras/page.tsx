"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Compras"
        description="Pedidos de compra a fornecedores e recebimento com atualização de estoque e custo."
        phaseNote="Fase 5 — pedido de compra, recebimento confirmado (só ele atualiza estoque e custo) e obrigação financeira quando aplicável."
      />
    </AppShell>
  );
}
