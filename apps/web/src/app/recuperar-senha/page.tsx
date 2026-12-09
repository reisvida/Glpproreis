"use client";

import { sendPasswordResetEmail } from "firebase/auth";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getFirebaseAuth, isFirebaseConfigured } from "../../lib/firebaseClient";

export default function RecoverPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!isFirebaseConfigured()) {
      setError("Firebase não configurado. Preencha as variáveis em .env.local.");
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(getFirebaseAuth(), email.trim());
      setSent(true);
    } catch {
      setError("Não foi possível enviar o e-mail. Confira o endereço e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <div className="card">
        <h1>Recuperar senha</h1>
        {sent ? (
          <p>
            Se existir uma conta com esse e-mail, você receberá um link para
            criar uma nova senha. Verifique também a caixa de spam.
          </p>
        ) : (
          <form onSubmit={handleSubmit}>
            <label htmlFor="email">E-mail da conta</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            {error && <p className="error">{error}</p>}
            <p>
              <button type="submit" className="button" disabled={busy}>
                {busy ? "Enviando…" : "Enviar link de recuperação"}
              </button>
            </p>
          </form>
        )}
        <p>
          <Link href="/login">Voltar para o login</Link>
        </p>
      </div>
    </main>
  );
}
