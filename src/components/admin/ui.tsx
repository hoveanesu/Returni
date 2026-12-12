"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { btnGhost, btnPrimary, cardCls, inputCls } from "@/lib/ui";

export const th = "px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted whitespace-nowrap";
export const td = "px-3 py-2 text-sm align-top";

export function PageHeader({ title, note, right }: { title: string; note?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "warn" | "ok" }) {
  return (
    <div className={`${cardCls} !p-4`}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${tone === "warn" ? "text-amber-700" : tone === "ok" ? "text-brand-green" : ""}`}>{value}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}

const BADGE: Record<string, string> = {
  active: "bg-green-100 text-green-800", approved: "bg-green-100 text-green-800", sent: "bg-green-100 text-green-800",
  completed: "bg-green-100 text-green-800", confirmed: "bg-green-100 text-green-800", paid: "bg-green-100 text-green-800",
  pending: "bg-amber-100 text-amber-800", submitted: "bg-amber-100 text-amber-800", held: "bg-amber-100 text-amber-800",
  selected: "bg-amber-100 text-amber-800", open: "bg-amber-100 text-amber-800", in_progress: "bg-blue-100 text-blue-800",
  notified: "bg-blue-100 text-blue-800", claimed: "bg-blue-100 text-blue-800",
  suspended: "bg-red-100 text-red-700", closed: "bg-red-100 text-red-700", rejected: "bg-red-100 text-red-700",
  skipped: "bg-red-100 text-red-700", reversed: "bg-red-100 text-red-700", void: "bg-red-100 text-red-700",
  cancelled: "bg-red-100 text-red-700", expired: "bg-surface-alt text-muted", off: "bg-surface-alt text-muted",
  none: "bg-surface-alt text-muted", resolved: "bg-surface-alt text-muted",
};
export function Badge({ v }: { v: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${BADGE[v.toLowerCase()] ?? "bg-surface-alt text-muted"}`}>
      {v.replace("_", " ")}
    </span>
  );
}

export function ErrorBox({ text }: { text: string }) {
  if (!text) return null;
  return <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{text}</p>;
}

export function Empty({ text }: { text: string }) {
  return <p className="px-3 py-6 text-center text-sm text-muted">{text}</p>;
}

export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <thead className="border-b border-sage/60 bg-surface-alt/60">
          <tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-sage/40">{children}</tbody>
      </table>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [local, setLocal] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => onChange(local), 350); // wait for the typing to pause
    return () => clearTimeout(t);
  }, [local, onChange]);
  return (
    <input
      type="search"
      className={inputCls + " sm:max-w-xs"}
      value={local}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => setLocal(e.target.value)}
    />
  );
}

export function Pager({ total, page, size, onPage }: { total: number; page: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="flex items-center justify-between gap-3 border-t border-sage/40 px-3 py-2 text-sm">
      <span className="text-muted">{total.toLocaleString("en-US")} total</span>
      <span className="flex items-center gap-2">
        <button type="button" className={btnGhost + " !py-1"} disabled={page <= 0} onClick={() => onPage(page - 1)}>Previous</button>
        <span className="text-muted">Page {page + 1} of {pages}</span>
        <button type="button" className={btnGhost + " !py-1"} disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </div>
  );
}

export function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-black/30" />
      <aside role="dialog" aria-label={title} className="relative h-full w-full max-w-xl overflow-y-auto bg-white p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1 text-muted hover:bg-surface-alt">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </aside>
    </div>
  );
}

export function KV({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-sage/40 py-2 first:border-t-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-right text-sm font-medium">{value || <span className="text-muted">-</span>}</dd>
    </div>
  );
}

export function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

// Case notes: written once, never edited or deleted (the database allows no changes).
export function Notes({ entity, id, notes, onAdded }: { entity: string; id: string; notes: { id: string; note: string; at: string; author: string }[]; onAdded: () => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    setErr("");
    const { createClient } = await import("@/lib/supabase/client");
    const { error } = await createClient().rpc("admin_add_note", { p_entity: entity, p_id: id, p_note: text });
    setBusy(false);
    if (error) return setErr(error.message);
    setText("");
    onAdded();
  }
  return (
    <Block title="Investigation notes">
      {notes.length === 0 ? <p className="text-sm text-muted">No notes yet.</p> : (
        <ul className="mb-3 space-y-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-xl bg-surface-alt p-3 text-sm">
              <p>{n.note}</p>
              <p className="mt-1 text-xs text-muted">{n.author} · {new Date(n.at).toLocaleString("en-GB", { timeZone: "Africa/Harare" })}</p>
            </li>
          ))}
        </ul>
      )}
      <textarea className={inputCls + " min-h-16"} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note for the record" aria-label="Add a note" />
      {err && <p role="alert" className="mt-1 text-xs text-red-700">{err}</p>}
      <button type="button" className={btnPrimary + " mt-2"} disabled={busy || text.trim().length < 3} onClick={add}>Add note</button>
      <p className="mt-1 text-xs text-muted">Notes cannot be edited or deleted.</p>
    </Block>
  );
}

// Simple bar chart, no extra libraries.
export function BarChart({ data, format, title }: { data: { label: string; value: number }[]; format?: (n: number) => string; title: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const f = format ?? ((n: number) => n.toLocaleString("en-US"));
  return (
    <figure className={`${cardCls} !p-4`}>
      <figcaption className="mb-3 text-sm font-semibold">{title}</figcaption>
      <div className="flex h-36 items-end gap-2" role="img" aria-label={title + ": " + data.map((d) => `${d.label} ${f(d.value)}`).join(", ")}>
        {data.map((d) => (
          <div key={d.label} className="flex h-full flex-1 flex-col justify-end text-center">
            <span className="mb-1 truncate text-[10px] text-muted">{f(d.value)}</span>
            <div className="rounded-t bg-brand-green" style={{ height: Math.max(2, (d.value / max) * 100) + "%" }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-2">
        {data.map((d) => <span key={d.label} className="flex-1 text-center text-[10px] text-muted">{d.label.slice(5)}</span>)}
      </div>
    </figure>
  );
}
