"use client";

import Link from "next/link";
import { useState } from "react";
import { adminAction, dayOnly, dollars, useAdminData, when } from "@/lib/admin";
import { Badge, ErrorBox, PageHeader } from "@/components/admin/ui";
import { btnGhost, btnPrimary, cardCls, inputCls } from "@/lib/ui";

type Winner = { id: string; customerId: string; customer: string; phone: string; prize: string | null; prizeCents: number | null; status: string; at: string; claimCode: string | null; claimMethod: string | null; claimContact: string | null; claimedAt: string | null; deadline: string | null; shares: number; voucherExpiresAt: string | null; redeemedAt: string | null; redeemedMerchant: string | null };
type Draw = { id: string; name: string; status: string; startsAt: string | null; drawAt: string | null; entries: number; eligible: number; held: number; drawable: boolean; winners: Winner[] };
const NEXT: Record<string, { to: string; label: string }[]> = {
  selected: [{ to: "notified", label: "Mark winner notified" }, { to: "cancelled", label: "Cancel" }],
  notified: [{ to: "claimed", label: "Mark prize claimed" }, { to: "cancelled", label: "Cancel" }],
  claimed: [{ to: "paid", label: "Mark voucher used (manual)" }, { to: "cancelled", label: "Cancel" }],
};

function DrawCard({ d, onChanged }: { d: Draw; onChanged: () => void }) {
  const [prize, setPrize] = useState("");
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function run() {
    const cents = value.trim() === "" ? null : Math.round(Number(value) * 100);
    if (cents !== null && (!Number.isFinite(cents) || cents < 0)) return setMsg("Enter the prize value as a number, for example 20.");
    if (!window.confirm(`Run the draw now? ${d.eligible} confirmed entries will be drawn from at random by the database. This cannot be repeated or undone, and is recorded in the audit log.`)) return;
    setBusy(true);
    const e = await adminAction("admin_run_gold_draw", { p_drop_id: d.id, p_prize: prize, p_prize_cents: cents });
    setBusy(false);
    if (e) return setMsg(e);
    setMsg("");
    onChanged();
  }
  async function move(w: Winner, to: string) {
    const note = to === "cancelled" ? window.prompt("Why is this winner being cancelled? (required)") : window.prompt("Add a note (optional)") ;
    if (to === "cancelled" && !note) return;
    if (!window.confirm(`Change this winner to "${to}"? This is recorded in the audit log.`)) return;
    const e = await adminAction("admin_set_winner_status", { p_winner: w.id, p_status: to, p_note: note || null });
    if (e) return setMsg(e);
    setMsg("");
    onChanged();
  }

  return (
    <div className={cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">{d.name} · draw {dayOnly(d.drawAt)}</h3>
          <p className="text-xs text-muted">{d.drawAt ? when(d.drawAt) : "No draw time"}</p>
        </div>
        <Badge v={d.status} />
      </div>
      <p className="mt-2 text-sm">{d.entries} entries · <b>{d.eligible} confirmed</b> · {d.held} held (customer not registered yet)</p>

      {d.winners.map((w) => (
        <div key={w.id} className="mt-3 rounded-xl bg-surface-alt p-3 text-sm">
          <p><b>{w.prize}</b> {w.prizeCents != null && `(${dollars(w.prizeCents)})`} <Badge v={w.status} /></p>
          <p className="text-muted">Winner: <Link className="underline" href={`/admin/customers?open=${w.customerId}`}>{w.customer}</Link> · {w.phone} · selected {when(w.at)}</p>
          <p className="mt-1">Claim code <b>{w.claimCode}</b>{w.deadline && ` · claim by ${dayOnly(w.deadline)}`} · {w.shares} {w.shares === 1 ? "share" : "shares"}</p>
          {w.claimedAt && <p className="mt-1 rounded-lg bg-white px-2 py-1">Voucher claimed {when(w.claimedAt)}{w.voucherExpiresAt && ` · valid until ${dayOnly(w.voucherExpiresAt)}`}{w.redeemedAt ? ` · redeemed at ${w.redeemedMerchant ?? "a store"} on ${dayOnly(w.redeemedAt)}` : " · not redeemed yet"}</p>}
          <p className="mt-2 flex flex-wrap gap-2">
            {(NEXT[w.status] ?? []).map((n) => <button key={n.to} type="button" className={n.to === "cancelled" ? btnGhost + " !py-1 text-xs" : btnPrimary + " !py-1 text-xs"} onClick={() => move(w, n.to)}>{n.label}</button>)}
          </p>
        </div>
      ))}

      {d.drawable && (
        <div className="mt-3 rounded-xl border border-sage/60 p-3">
          <p className="mb-2 text-sm font-semibold">Run this draw</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
            <input className={inputCls} placeholder="Prize, for example $20 grocery voucher" value={prize} maxLength={120} onChange={(e) => setPrize(e.target.value)} aria-label="Prize" />
            <input className={inputCls} placeholder="Value (USD)" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Prize value in dollars" />
          </div>
          <button type="button" className={btnPrimary + " mt-2"} disabled={busy || prize.trim().length < 2 || d.eligible === 0} onClick={run}>{busy ? "Drawing…" : "Draw the winner"}</button>
          <p className="mt-1 text-xs text-muted">The winner is picked at random by the database from confirmed entries only. You cannot choose, repeat or undo it.</p>
        </div>
      )}
      {d.status === "active" && !d.drawable && d.winners.length === 0 && <p className="mt-3 text-xs text-muted">This draw opens for drawing at its draw time.</p>}
      <ErrorBox text={msg} />
    </div>
  );
}

export default function AdminGoldDropPage() {
  const { data, error, reload } = useAdminData<{ draws: Draw[] }>("admin_gold_drop_overview");
  return (
    <div>
      <PageHeader title="Gold Drop" note="Weekly draws every Sunday 18:00 (Harare). Every draw action is audited." />
      <ErrorBox text={error} />
      <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-900">
        Before running real prize draws, check whether Zimbabwe requires a promotional competition or lottery permit for Gold Drop and keep the proof with your records.
      </p>
      <div className="space-y-4">
        {(data?.draws ?? []).map((d) => <DrawCard key={d.id} d={d} onChanged={reload} />)}
        {data && data.draws.length === 0 && <p className="text-sm text-muted">No draws exist yet. The first one is created with the first sale.</p>}
      </div>
    </div>
  );
}
