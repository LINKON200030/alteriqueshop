"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).error || "Could not sign in");
    router.replace(next.startsWith("/") ? next : "/");
  }

  return (
    <form onSubmit={submit} className="modal" style={{ maxWidth: 380 }}>
      <div className="serif" style={{ fontSize: 40, textAlign: "center" }}>alterique</div>
      <div className="small" style={{ textAlign: "center" }}>Shop system — staff sign in</div>
      {error && <div className="error">{error}</div>}
      <div className="field">
        <label className="lbl" htmlFor="pw">Password</label>
        <input id="pw" className="input" type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <button type="submit" className="btn dark block" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

export default function Login() {
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--linen)", padding: 16 }}>
      <Suspense><LoginForm /></Suspense>
    </main>
  );
}
