"use client";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { receiptText, type OutboxRow } from "@/lib/messaging/outbox";
import { maskPhone } from "@/lib/messaging/util";
import { btnGhost, cardCls } from "@/lib/ui";
const LABEL: Record<string, string> = {
  pending: "Queued: RETURNi will send it",
  sent: "Sent by RETURNi",
  skipped: "Not sent",
};
const STYLE: Record<string, string> = {
  pending: "bg-blue-50 text-brand-blue",
  sent: "bg-green-50 text-green-800",
  skipped: "bg-amber-50 text-amber-800",
};
function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Africa/Harare",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export default function MessagesPage() {
  const [rows, setRows] = useState<OutboxRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await createClient()
      .from("whatsapp_outbox")
      .select("id, status, skip_reason, phone, payload, created_at, sent_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (e) setError(e.message);
    else {
      setRows((data ?? []) as OutboxRow[]);
      setError(null);
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Messages</h1>
          <p className="text-sm text-muted">WhatsApp receipts RETURNi sends to your customers</p>
        </div>
        <button className={btnGhost} onClick={load}>
          Refresh
        </button>
      </div>
      {error && (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {loading ? (
        <p className="text-sm text-muted">Loading...</p>
      ) : rows.length === 0 ? (
        <section className={cardCls}>
          <p className="text-sm text-muted">
            No messages yet. A receipt appears here after you record a sale.
          </p>
        </section>
      ) : (
        <div className="space-y-3">
          {rows.map((m) => (
            <section key={m.id} className={cardCls}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Receipt {m.payload.receiptNo}</p>
                  <p className="text-xs text-muted">
                    {maskPhone(m.phone)} - {when(m.created_at)}
                  </p>
                </div>
                <span
                  className={
                    "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold " +
                    (STYLE[m.status] ?? "bg-surface-alt text-muted")
                  }
                >
                  {LABEL[m.status] ?? m.status}
                </span>
              </div>
              {m.status === "skipped" && m.skip_reason && (
                <p className="mt-2 text-xs text-muted">{m.skip_reason}</p>
              )}
              <button
                className={btnGhost + " mt-3 text-xs"}
                onClick={() => setOpen(open === m.id ? null : m.id)}
              >
                {open === m.id ? "Hide message" : "View message"}
              </button>
              {open === m.id && (
                <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-surface-alt p-3 text-xs">
                  {receiptText(m.payload)}
                </pre>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}