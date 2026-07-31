"use client";

import { ArrowLeft, LockKeyhole } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { createBrowserSupabase, hasBrowserSupabase } from "@/lib/supabase-browser";

export function LoginForm({ campus }: { campus?: "seattleu" } = {}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    if (!hasBrowserSupabase()) {
      setError("Supabase auth is not configured. Add the Supabase URL and publishable key, or enable MOSAIC_DEV_AUTH_BYPASS=true for local demos only.");
      return;
    }
    setBusy(true);
    setError("");
    const client = createBrowserSupabase()!;
    const { data, error: authError } = await client.auth.signInWithPassword({ email, password });
    if (authError) {
      setError(authError.message);
      setBusy(false);
      return;
    }
    if (data.user?.app_metadata?.mosaic_role !== "admin") {
      await client.auth.signOut();
      setError("This account does not have command-center access. Contact an administrator.");
      setBusy(false);
      return;
    }
    window.location.assign("/dashboard");
  }

  return (
    <main className={["login-shell", campus === "seattleu" && "login-shell-seattleu"].filter(Boolean).join(" ")}>
      <Link href="/" className="login-back"><ArrowLeft /> MOSAIC home</Link>
      <section className="login-card">
        <span className="login-icon"><LockKeyhole /></span>
        <p className="report-eyebrow">Restricted workspace</p>
        <h1>{campus === "seattleu" ? "Seattle U operator sign in" : "Operator sign in"}</h1>
        <p>{campus === "seattleu" ? "Use your approved Seattle University pilot account to open the campus command center." : "Public reports and private evidence are available only to approved command-center operators."}</p>
        <form onSubmit={signIn}>
          <label>Email<input type="email" required autoFocus autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
          <label>Password<input type="password" required autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
          {error && <div className="report-error" role="alert">{error}</div>}
          <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        {!campus && <p className="login-campus-link"><Link href="/login/seattleu">Seattle U operator sign in</Link></p>}
      </section>
    </main>
  );
}
