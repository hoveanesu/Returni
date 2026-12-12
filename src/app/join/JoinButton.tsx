"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// "Forgot your password?" one-tap sign-in with the invitation link.
export default function JoinButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/join/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const j = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && j.ok) {
        router.push("/app");
        router.refresh();
        return;
      }
      setError(j.error ?? "Could not sign you in. Please try again.");
    } catch {
      setError("Could not reach RETURNi. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="text-sm font-medium text-brand-green underline disabled:opacity-60"
      >
        {busy ? "Please wait..." : "Forgot your password? Sign in with this invitation link"}
      </button>
    </div>
  );
}
