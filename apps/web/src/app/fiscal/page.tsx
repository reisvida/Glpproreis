"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Fiscal"
        description="Documentos fiscais, XML, DANFE e eventos. Emissão real só na Fase 6, com provedor e certificado validados."
        phaseNote="Fase 6 — integração fiscal real (NF-e 55, NFC-e 65), em homologação antes de produção. Nenhum documento fictício é apresentado como autorizado."
      />
    </AppShell>
  );
}
