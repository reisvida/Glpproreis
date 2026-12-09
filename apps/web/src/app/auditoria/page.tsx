"use client";

import AppShell from "../../components/AppShell";
import ModulePage from "../../components/ModulePage";

export default function Page() {
  return (
    <AppShell>
      <ModulePage
        title="Auditoria"
        description="Quem fez o quê, quando, com dados de antes e depois."
        phaseNote="Fase 7 — auditoria completa e consultável. Os registros já são gravados pelas Cloud Functions desde a Fase 1 e não podem ser alterados nem apagados pelo usuário."
      />
    </AppShell>
  );
}
