"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Marketing"
        description="Novos clientes, origem, campanhas e conversão; pedidos e receita por bairro."
        phaseNote="Fase 7 — painel comercial, rastreamento de Google Ads, Meta Ads, WhatsApp e QR Codes, e mapa de calor de vendas por bairro."
      />
    </AppShell>
  );
}
