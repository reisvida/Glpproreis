"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Entregas"
        description="Central de despacho, painel de entregadores e acompanhamento de cada entrega."
        phaseNote="Fase 4 — central de despacho, painel do entregador (só as entregas dele) e aplicativo web do entregador com mapa, navegação, iniciar/concluir entrega, ocorrência e comprovante."
      />
    </AppShell>
  );
}
