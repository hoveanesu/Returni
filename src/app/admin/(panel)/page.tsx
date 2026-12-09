"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LINK_PLACEHOLDER, receiptText, whatsappLink, type OutboxRow } from "@/lib/messaging/outbox";
import { usd } from "@/lib/messaging/util";
import { btnGhost, btnPrimary, cardCls, inputCls } from "@/lib/ui";
type Tab = "pending" | "sent" | "skipped";
function siteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    (typeof window !== "undefined" ? window.location.origin : "")
  );
}
function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Africa/Harare",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export default function AdminReceiptsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<OutboxRow[]>([]);
  const [tab, setTab] = useState<Tab>("pending");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [stopPhone, setStopPhone] = useState("");
  const [stopMsg, setStopMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await createClient()
      .from("whatsapp_outbox")
      .select("id, customer_id, status, skip_reason, phone, payload, created_at, sent_at")
      .order("created_at", { ascending: false })
      .limit(300);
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
  const pending = rows
    .filter((r) => r.status === "pending")
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const sent = rows.filter((r) => r.status === "sent");
  const skipped = rows.filter((r) => r.status === "skipped");
  const shown = tab === "pending" ? pending : tab === "sent" ? sent : skipped;
  async function mark(id: string, status: "sent" | "pending") {
    setBusy(id);
    const { error: e } = await createClient().rpc("admin_mark_outbox", {
      p_id: id,
      p_status: status,
    });
    if (e) setError(e.message);
    setBusy(null);
    await load();
  }
  // Open the WhatsApp tab straight from the click (browsers block it otherwise),
  // then add the customer's personal link and send.
  async function send(row: OutboxRow) {
    if (!row.customer_id) {
      setError("Missing customer reference. Refresh the page.");
      return;
    }
    const tab = window.open("about:blank", "_blank");
    setBusy(row.id);
    const { data: token, error: e } = await createClient().rpc("admin_issue_join_link", {
      p_customer_id: row.customer_id,
    });
    if (e) {
      tab?.close();
      setError(e.message);
      setBusy(null);
      return;
    }
    const base = siteUrl().replace(/\/$/, "");
    const link = token ? base + "/join?t=" + token : base + "/app";
    const url = whatsappLink(row.phone, receiptText(row.payload, link));
    if (tab) tab.location.href = url;
    else window.open(url, "_blank");
    setBusy(null);
    await mark(row.id, "sent");
  }
  async function markStop() {
    setStopMsg(null);
    const { data, error: e } = await createClient().rpc("admin_mark_stop", {
      p_phone: stopPhone,
    });
    if (e) setStopMsg({ ok: false, text: e.message });
    else if (data === "ignored")
      setStopMsg({ ok: false, text: "That does not look like a Zimbabwe number." });
    else {
      setStopMsg({ ok: true, text: "Saved. No more messages to that number." });
      setStopPhone("");
    }
    await load();
  }
  async function signOut() {
    await createClient().auth.signOut();
    router.push("/admin/login");
    router.refresh();
  }
  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "pending", label: "To send", n: pending.length },
    { id: "sent", label: "Sent", n: sent.length },
    { id: "skipped", label: "Not sent", n: skipped.length },
  ];
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Receipts</h1>
          <p className="text-sm text-muted">
            Send from the connected RETURNi WhatsApp. {pending.length} waiting.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            className={btnPrimary}
            disabled={pending.length === 0}
            onClick={() => pending[0] && send(pending[0])}
          >
            Send next
          </button>
          <button className={btnGhost} onClick={load}>
            Refresh
          </button>
          <button className={btnGhost} onClick={signOut}>
            Sign out
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      <section className={cardCls + " mb-5"}>
        <h2 className="mb-2 text-sm font-semibold">Customer replied STOP?</h2>
        <div className="flex flex-wrap gap-2">
          <input
            className={inputCls + " max-w-xs"}
            inputMode="tel"
            placeholder="0771234567 or +263771234567"
            value={stopPhone}
            onChange={(e) => setStopPhone(e.target.value)}
          />
          <button className={btnGhost} disabled={!stopPhone.trim()} onClick={markStop}>
            Save STOP
          </button>
        </div>
        {stopMsg && (
          <p
            role={stopMsg.ok ? "status" : "alert"}
            className={"mt-2 text-xs " + (stopMsg.ok ? "text-green-800" : "text-red-700")}
          >
            {stopMsg.text}
          </p>
        )}
      </section>
      <div role="tablist" className="mb-4 flex gap-1 border-b border-sage/60">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={
              "border-b-2 px-3 py-2 text-sm font-medium " +
              (tab === t.id
                ? "border-brand-green text-brand-green"
                : "border-transparent text-muted hover:text-brand-navy")
            }
          >
            {t.label} ({t.n})
          </button>
        ))}
      </div>
      {loading ? (
        <p className="text-sm text-muted">Loading...</p>
      ) : shown.length === 0 ? (
        <section className={cardCls}>
          <p className="text-sm text-muted">Nothing here.</p>
        </section>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => (
            <section key={r.id} className={cardCls}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {r.payload.customerName || "Customer"} - {r.phone}
                  </p>
                  <p className="text-xs text-muted">
                    {r.payload.merchantName} - Receipt {r.payload.receiptNo} -{" "}
                    {usd(Number(r.payload.totalCents))} - {when(r.created_at)}
                  </p>
                  {r.status === "sent" && (
                    <p className="text-xs text-muted">Marked sent {when(r.sent_at)}</p>
                  )}
                  {r.status === "skipped" && r.skip_reason && (
                    <p className="text-xs text-muted">{r.skip_reason}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  {r.status === "pending" && (
                    <button className={btnPrimary} disabled={busy === r.id} onClick={() => send(r)}>
                      Send
                    </button>
                  )}
                  {r.status === "sent" && (
                    <button
                      className={btnGhost}
                      disabled={busy === r.id}
                      onClick={() => mark(r.id, "pending")}
                    >
                      Undo
                    </button>
                  )}
                </div>
              </div>
              <button
                className={btnGhost + " mt-3 text-xs"}
                onClick={() => setOpen(open === r.id ? null : r.id)}
              >
                {open === r.id ? "Hide message" : "View message"}
              </button>
              {open === r.id && (
                <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-surface-alt p-3 text-xs">
                  {receiptText(r.payload, LINK_PLACEHOLDER)}
                </pre>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}