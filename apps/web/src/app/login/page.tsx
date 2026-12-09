"use client";

import { signInWithEmailAndPassword } from "firebase/auth";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuth } from "../../lib/auth";
import { getFirebaseAuth, isFirebaseConfigured } from "../../lib/firebaseClient";

export default function LoginPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) {
    router.replace("/dashboard");
    return <main className="center">Redirecionando…</main>;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!isFirebaseConfigured()) {
      setError("Firebase não configurado. Preencha as variáveis em .env.local.");
      return;
    }
    setBusy(true);
    try {
      await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password);
      router.replace("/dashboard");
    } catch {
      setError("E-mail ou senha inválidos. Confira os dados e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <div className="card">
        <h1>REIS GÁS PRO</h1>
        <p className="muted">Vista Alegre Gás — Barra Mansa - RJ</p>
        <form onSubmit={handleSubmit}>
          <label htmlFor="email">E-mail</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <label htmlFor="password">Senha</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {error && <p className="error">{error}</p>}
          <p>
            <button type="submit" className="button" disabled={busy}>
              {busy ? "Entrando…" : "Entrar"}
            </button>
          </p>
        </form>
        <p>
          <Link href="/recuperar-senha">Esqueci minha senha</Link>
        </p>
      </div>
    </main>
  );
}
