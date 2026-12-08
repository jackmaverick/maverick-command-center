"use client";

import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function LoginForm() {
  const searchParams = useSearchParams();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, next: searchParams.get("next") }) });
      const result = await response.json() as { redirectTo?: string; error?: string };
      if (!response.ok) { setError(result.error ?? "Unable to sign in"); return; }
      window.location.assign(result.redirectTo ?? "/");
    } catch { setError("Unable to sign in"); } finally { setBusy(false); }
  }

  return <form className="mt-6 space-y-4" onSubmit={submit}>
    <div><label htmlFor="password" className="mb-2 block text-sm text-[#8b949e]">Password</label><input id="password" name="password" type="password" autoFocus required value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-md border border-[#30363d] bg-[#0d1117] px-3 py-2 text-[#e6edf3] outline-none focus:border-[#58a6ff]" /></div>
    {error && <p role="alert" className="text-sm text-[#f85149]">{error}</p>}
    <button type="submit" disabled={busy} className="w-full rounded-md bg-[#238636] px-3 py-2 text-sm font-medium text-white hover:bg-[#2ea043] disabled:cursor-wait disabled:opacity-60">{busy ? "Signing in…" : "Sign in"}</button>
  </form>;
}
