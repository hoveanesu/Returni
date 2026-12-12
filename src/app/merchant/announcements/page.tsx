"use client";

import { useCallback, useEffect, useState } from "react";
import { fmtDateTime } from "@/lib/format";
import { getMyMerchant } from "@/lib/supabase/sales";
import { createClient } from "@/lib/supabase/client";
import { btnPrimary, cardCls, inputCls } from "@/lib/ui";

type Sent = { id: string; title: string; body: string; sent: number; at: string };

export default function AnnouncementsPage() {
  const [merchantId, setMerchantId] = useState("");
  const [history, setHistory] = useState<Sent[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(async (id: string) => {
    const { data, error: e } = await createClient().rpc("merchant_announcements_list", {
      p_merchant_id: id,
    });
    if (e) throw new Error(e.message);
    setHistory((data as Sent[]) ?? []);
  }, []);

  useEffect(() => {
    getMyMerchant()
      .then(async (m) => {
        setMerchantId(m.id);
        await load(m.id);
      })
      .catch((e: Error) => setError(e.message));
  }, [load]);

  async function send() {
    if (!merchantId || busy) return;
    if (!window.confirm("Send this announcement to your customers now? It cannot be taken back.")) return;
    setBusy(true);
    setError("");
    setDone("");
    const { data, error: e } = await createClient().rpc("post_merchant_announcement", {
      p_merchant_id: merchantId,
      p_title: title,
      p_body: body,
    });
    setBusy(false);
    if (e) {
      setError(e.message);
      return;
    }
    const sent = (data as { sent: number }).sent;
    setDone(`Sent to ${sent} customer${sent === 1 ? "" : "s"}.`);
    setTitle("");
    setBody("");
    load(merchantId).catch(() => {});
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">Announcements</h1>
      <p className="mb-5 text-sm text-muted">
        Send an important message to customers who have bought from you and use the RETURNi app.
        They see it as a pop-up and in their notifications. You can send 2 every 24 hours.
      </p>

      <div className={cardCls}>
        <label className="block text-sm font-medium" htmlFor="ann-title">
          Title
        </label>
        <input
          id="ann-title"
          className={inputCls + " mt-1"}
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Closed on Monday"
        />
        <label className="mt-4 block text-sm font-medium" htmlFor="ann-body">
          Message
        </label>
        <textarea
          id="ann-body"
          className={inputCls + " mt-1 min-h-24"}
          maxLength={240}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="We are closed this Monday for stocktake. Back on Tuesday."
        />
        <p className="mt-1 text-xs text-muted">{body.length}/240</p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="mt-3 text-sm text-green-800">
            {done}
          </p>
        )}
        <button
          type="button"
          onClick={send}
          disabled={busy || !merchantId || !title.trim() || !body.trim()}
          className={btnPrimary + " mt-4"}
        >
          {busy ? "Sending…" : "Send announcement"}
        </button>
      </div>

      <h2 className="mb-2 mt-6 text-base font-semibold">Recently sent</h2>
      {history.length === 0 ? (
        <p className="text-sm text-muted">Nothing sent yet.</p>
      ) : (
        <ul className="space-y-2">
          {history.map((h) => (
            <li key={h.id} className={cardCls}>
              <p className="text-sm font-semibold">{h.title}</p>
              <p className="text-sm text-muted">{h.body}</p>
              <p className="mt-1 text-xs text-muted">
                {fmtDateTime(h.at)} · sent to {h.sent}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
