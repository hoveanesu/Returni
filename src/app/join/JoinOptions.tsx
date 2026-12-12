"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { btnGhost, btnPrimary, card, inputCls } from "@/lib/ui";
import JoinButton from "./JoinButton";

type Props = {
  token: string | null; // a valid invitation link, or null
  maskedPhone: string;
  registered: boolean;
  hasPassword: boolean;
};

type Open = "signin" | "create" | null;

async function post(
  url: string,
  body: Record<string, string>
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = (await res.json()) as { ok?: boolean; error?: string };
    return { ok: res.ok && !!j.ok, error: j.error };
  } catch {
    return { ok: false, error: "Could not reach RETURNi. Check your connection and try again." };
  }
}

export default function JoinOptions({ token, maskedPhone, registered, hasPassword }: Props) {
  const router = useRouter();
  const alreadyHasAccount = registered && hasPassword;
  const [open, setOpen] = useState<Open>(token && !alreadyHasAccount ? "create" : "signin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [signPhone, setSignPhone] = useState("");
  const [signPass, setSignPass] = useState("");
  const [phone, setPhone] = useState("");
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");

  function toggle(which: "signin" | "create") {
    setError(null);
    setOpen(open === which ? null : which);
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await post("/api/customer/signin", { phone: signPhone, password: signPass });
    if (r.ok) {
      router.push("/app");
      router.refresh();
      return;
    }
    setError(r.error ?? "Could not sign in.");
    setBusy(false);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (pass.length < 8) {
      setError("Your password must be at least 8 characters.");
      return;
    }
    if (pass !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    const r = await post("/api/join/register", { token, phone, password: pass, confirm });
    if (r.ok) {
      router.push("/app");
      router.refresh();
      return;
    }
    setError(r.error ?? "Could not create your account.");
    setBusy(false);
  }

  const errorBox = error && (
    <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
      {error}
    </p>
  );

  return (
    <div className="space-y-3">
      {/* ---------- Already a member? ---------- */}
      <section className={`${card} space-y-4`}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold">Already a member?</p>
          <button type="button" className={btnGhost} onClick={() => toggle("signin")}>
            SIGN IN
          </button>
        </div>
        {open === "signin" && (
          <form onSubmit={signIn} className="space-y-3">
            <label className="block text-sm font-medium">
              WhatsApp number
              <input
                className={inputCls + " mt-1"}
                inputMode="tel"
                autoComplete="username"
                placeholder="0771234567"
                value={signPhone}
                onChange={(e) => setSignPhone(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              Password
              <input
                className={inputCls + " mt-1"}
                type="password"
                autoComplete="current-password"
                value={signPass}
                onChange={(e) => setSignPass(e.target.value)}
              />
            </label>
            {errorBox}
            <button
              className={btnPrimary + " w-full"}
              disabled={busy || !signPhone.trim() || !signPass}
            >
              {busy ? "Please wait..." : "SIGN IN"}
            </button>
            {token && registered && <JoinButton token={token} />}
          </form>
        )}
      </section>

      {/* ---------- New to RETURNi? ---------- */}
      <section className={`${card} space-y-4`}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold">New to RETURNi?</p>
          {token && (
            <button type="button" className={btnPrimary} onClick={() => toggle("create")}>
              CREATE AN ACCOUNT
            </button>
          )}
        </div>

        {!token && (
          <p className="text-sm text-muted">
            RETURNi is invitation-only. Your invitation link is in the WhatsApp receipt RETURNi
            sends you after a purchase.
          </p>
        )}

        {token && open === "create" && alreadyHasAccount && (
          <div className="space-y-3">
            <p className="text-sm">
              You already have an account with this number. Please sign in.
            </p>
            <button
              type="button"
              className={btnPrimary + " w-full"}
              onClick={() => {
                setError(null);
                setOpen("signin");
              }}
            >
              GO TO SIGN IN
            </button>
          </div>
        )}

        {token && open === "create" && !alreadyHasAccount && (
          <form onSubmit={create} className="space-y-3">
            <p className="text-sm text-muted">
              {registered
                ? "Set a password for your RETURNi account."
                : "Create your password to claim your rewards."}
            </p>
            <label className="block text-sm font-medium">
              Your invited WhatsApp number
              <input
                className={inputCls + " mt-1"}
                inputMode="tel"
                autoComplete="username"
                placeholder="0771234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <span className="mt-1 block text-xs font-normal text-muted">
                The number this invitation was sent to (ends {maskedPhone}).
              </span>
            </label>
            <label className="block text-sm font-medium">
              Password
              <input
                className={inputCls + " mt-1"}
                type="password"
                autoComplete="new-password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
              />
              <span className="mt-1 block text-xs font-normal text-muted">
                At least 8 characters.
              </span>
            </label>
            <label className="block text-sm font-medium">
              Confirm password
              <input
                className={inputCls + " mt-1"}
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
            {errorBox}
            <button
              className={btnPrimary + " w-full"}
              disabled={busy || !phone.trim() || !pass || !confirm}
            >
              {busy ? "Please wait..." : registered ? "SET PASSWORD" : "CREATE MY ACCOUNT"}
            </button>
            {!registered && (
              <p className="text-center text-xs text-muted">
                By creating an account you agree to our{" "}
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
          </form>
        )}
      </section>
    </div>
  );
}
