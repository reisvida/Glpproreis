import type { ReactNode } from "react";

// Página-padrão de módulo na Fase 1: título, descrição e estado vazio.
// Sem botões sem função: nada aqui promete uma ação que não existe.
export default function ModulePage({
  title,
  description,
  phaseNote,
  children,
}: {
  title: string;
  description: string;
  phaseNote: string;
  children?: ReactNode;
}) {
  return (
    <div>
      <h1>{title}</h1>
      <p className="muted">{description}</p>
      <div className="card">
        <p>{phaseNote}</p>
        {children}
      </div>
    </div>
  );
}
