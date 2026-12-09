"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { ROLE_LABELS } from "../lib/types";

// Menu lateral — sem PDV: a venda é por atendimento e pedido.
const MENU: { href: string; label: string }[] = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/atendimento", label: "Atendimento" },
  { href: "/pedidos", label: "Pedidos" },
  { href: "/entregas", label: "Entregas" },
  { href: "/clientes", label: "Clientes" },
  { href: "/produtos", label: "Produtos" },
  { href: "/estoque", label: "Estoque" },
  { href: "/compras", label: "Compras" },
  { href: "/fornecedores", label: "Fornecedores" },
  { href: "/financeiro", label: "Financeiro" },
  { href: "/caixa", label: "Caixa" },
  { href: "/fiscal", label: "Fiscal" },
  { href: "/marketing", label: "Marketing" },
  { href: "/relatorios", label: "Relatórios" },
  { href: "/funcionarios", label: "Funcionários" },
  { href: "/auditoria", label: "Auditoria" },
  { href: "/configuracoes", label: "Configurações" },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const { configured, loading, user, profile, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  if (loading) {
    return <main className="center">Carregando…</main>;
  }

  if (!configured) {
    return (
      <main className="center">
        <div className="card">
          <h1>REIS GÁS PRO</h1>
          <p>
            O Firebase ainda não está configurado. Preencha as variáveis
            NEXT_PUBLIC_FIREBASE_* em <code>.env.local</code> (veja{" "}
            <code>.env.example</code>).
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    router.replace("/login");
    return <main className="center">Redirecionando para o login…</main>;
  }

  if (user && !profile) {
    return (
      <main className="center">
        <div className="card">
          <h1>Acesso incompleto</h1>
          <p>
            Seu login existe, mas ainda não há um perfil (empresa e papel)
            vinculado a ele. Peça ao proprietário para criar seu perfil.
          </p>
          <button type="button" className="button" onClick={() => void logout()}>
            Sair
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="shell">
      <button
        type="button"
        className="menu-toggle"
        onClick={() => setMenuOpen((open) => !open)}
        aria-label="Abrir ou fechar o menu"
      >
        ☰ Menu
      </button>
      <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
        <div className="brand">
          <strong>REIS GÁS PRO</strong>
          <span>Vista Alegre Gás</span>
        </div>
        <nav>
          {MENU.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={pathname === item.href ? "active" : ""}
              onClick={() => setMenuOpen(false)}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <span>
            {profile?.fullName} · {profile ? ROLE_LABELS[profile.role] : ""}
          </span>
          <div className="topbar-actions">
            <button
              type="button"
              className="button-ghost"
              onClick={() => setNotificationsOpen((open) => !open)}
              aria-label="Notificações"
            >
              Notificações
            </button>
            <button type="button" className="button-ghost" onClick={() => void logout()}>
              Sair
            </button>
          </div>
          {notificationsOpen && (
            <div className="notifications">
              <strong>Notificações</strong>
              <p>Nenhuma notificação no momento.</p>
            </div>
          )}
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
