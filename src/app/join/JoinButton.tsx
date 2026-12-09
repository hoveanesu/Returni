"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { btnPrimary } from "@/lib/ui";

export default function JoinButton({
  token,
  returning,
}: {
  token: string;
  returning: boolean;
}) {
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
      setError(j.error ?? "Could not open your account. Please try again.");
    } catch {
      setError("Could not reach RETURNi. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <button className={btnPrimary + " w-full"} disabled={busy} onClick={go}>
        {busy ? "Please wait..." : returning ? "Open my account" : "Join RETURNi"}
      </button>
      {!returning && (
        <p className="text-center text-xs text-muted">
          By tapping Join RETURNi you agree to our{" "}
          <Link href="/terms" className="underline">
            terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline">
            privacy policy
          </Link>
          , and to receive receipts and rewards on WhatsApp. You can reply STOP at any time.
        </p>
      )}
    </div>
  );
}
