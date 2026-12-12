"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { savePrefs, type NotifPrefs } from "@/lib/notifications";
import { btnGhost, btnPrimary, inputCls } from "@/lib/ui";

type Msg = { ok: boolean; text: string } | null;

function Note({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p
      role={msg.ok ? "status" : "alert"}
      className={"text-xs " + (msg.ok ? "text-green-800" : "text-red-700")}
    >
      {msg.text}
    </p>
  );
}

export function NameForm({ initialName }: { initialName: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { error } = await createClient().rpc("customer_update_name", { p_name: name });
    setBusy(false);
    if (error) setMsg({ ok: false, text: error.message });
    else {
      setMsg({ ok: true, text: "Saved." });
      router.refresh();
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <label className="block text-sm font-medium">
        Your name
        <input
          className={inputCls + " mt-1"}
          value={name}
          maxLength={60}
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="flex items-center gap-3">
        <button className={btnGhost} disabled={busy || !name.trim() || name === initialName}>
          {busy ? "Saving..." : "Save name"}
        </button>
        <Note msg={msg} />
      </div>
    </form>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={
          "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60 " +
          (checked ? "bg-brand-green" : "bg-sage")
        }
      >
        <span
          className={
            "absolute top-0.5 size-5 rounded-full bg-white transition-all " +
            (checked ? "left-[22px]" : "left-0.5")
          }
        />
      </button>
    </div>
  );
}

export function PreferencesForm({
  whatsapp,
  marketing,
}: {
  whatsapp: boolean;
  marketing: boolean;
}) {
  const [w, setW] = useState(whatsapp);
  const [m, setM] = useState(marketing);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function save(nextW: boolean, nextM: boolean) {
    const prevW = w;
    const prevM = m;
    setW(nextW);
    setM(nextW ? nextM : false);
    setBusy(true);
    setMsg(null);
    const { error } = await createClient().rpc("customer_set_preferences", {
      p_whatsapp: nextW,
      p_marketing: nextM,
    });
    setBusy(false);
    if (error) {
      setW(prevW);
      setM(prevM);
      setMsg({ ok: false, text: error.message });
    } else {
      setMsg({ ok: true, text: "Saved." });
    }
  }

  return (
    <div>
      <div className="divide-y divide-sage/40">
        <Toggle
          label="Receipts and rewards on WhatsApp"
          hint="Your receipts, BackPay and Gold Drop updates."
          checked={w}
          disabled={busy}
          onChange={(v) => save(v, m)}
        />
        <Toggle
          label="Offers and promotions"
          hint="Special offers from businesses you shop at."
          checked={m}
          disabled={busy || !w}
          onChange={(v) => save(w, v)}
        />
      </div>
      <Note msg={msg} />
    </div>
  );
}

// In-app notification choices. Uses the same save function as the bell's own panel.
export function InAppPreferences({ initial }: { initial: NotifPrefs }) {
  const [p, setP] = useState<NotifPrefs>(initial);
  const [msg, setMsg] = useState<Msg>(null);

  async function change(key: keyof NotifPrefs, value: boolean) {
    const before = p;
    const next = { ...p, [key]: value };
    setP(next);
    setMsg(null);
    try {
      await savePrefs(next);
      setMsg({ ok: true, text: "Saved." });
    } catch {
      setP(before);
      setMsg({ ok: false, text: "Could not save that setting. Please try again." });
    }
  }

  return (
    <div>
      <div className="divide-y divide-sage/40">
        <Toggle
          label="Pop-ups"
          hint="Small alerts while you use the app."
          checked={p.popups}
          onChange={(v) => change("popups", v)}
        />
        <Toggle
          label="BackPay and Gold Drop"
          hint="Rewards, entries and results."
          checked={p.rewards}
          onChange={(v) => change("rewards", v)}
        />
        <Toggle
          label="RETURNi Prices"
          hint="New offers from your shops."
          checked={p.offers}
          onChange={(v) => change("offers", v)}
        />
        <Toggle
          label="Shop announcements"
          hint="Important news from your shops."
          checked={p.announcements}
          onChange={(v) => change("announcements", v)}
        />
      </div>
      <Note msg={msg} />
      <p className="mt-1 text-xs text-muted">
        Purchase confirmations and prizes you win are always sent.
      </p>
    </div>
  );
}

export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pass.length < 8) {
      setMsg({ ok: false, text: "Your password must be at least 8 characters." });
      return;
    }
    if (pass !== confirm) {
      setMsg({ ok: false, text: "The two passwords do not match." });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/customer/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pass, confirm }),
      });
      const j = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && j.ok) {
        setMsg({ ok: true, text: "Password saved. Use it to sign in with your WhatsApp number." });
        setPass("");
        setConfirm("");
      } else {
        setMsg({ ok: false, text: j.error ?? "Could not save your password." });
      }
    } catch {
      setMsg({ ok: false, text: "Could not reach RETURNi. Please try again." });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <p className="text-sm font-medium">{hasPassword ? "Change password" : "Set a password"}</p>
      <input
        className={inputCls}
        type="password"
        autoComplete="new-password"
        placeholder="New password (8+ characters)"
        value={pass}
        onChange={(e) => setPass(e.target.value)}
      />
      <input
        className={inputCls}
        type="password"
        autoComplete="new-password"
        placeholder="Confirm new password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      <div className="flex items-center gap-3">
        <button className={btnGhost} disabled={busy || !pass || !confirm}>
          {busy ? "Saving..." : hasPassword ? "Change password" : "Set password"}
        </button>
        <Note msg={msg} />
      </div>
    </form>
  );
}

export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    await createClient().auth.signOut();
    router.push("/join");
    router.refresh();
  }

  return (
    <button className={btnPrimary + " w-full"} disabled={busy} onClick={logout}>
      {busy ? "Signing out..." : "Log out"}
    </button>
  );
}
