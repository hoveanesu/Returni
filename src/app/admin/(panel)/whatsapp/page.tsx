"use client";

import Link from "next/link";
import { dollars, useAdminData, when } from "@/lib/admin";
import { Badge, Empty, ErrorBox, PageHeader, Stat, Table, td } from "@/components/admin/ui";
import { cardCls } from "@/lib/ui";

type Data = {
  counts: { sent: number; pending: number; skipped: number; sent7: number };
  skipReasons: { reason: string; n: number }[];
  outbox: { id: string; status: string; reason: string | null; phone: string; receiptNo: string | null; merchant: string | null; createdAt: string; sentAt: string | null }[];
  consents: { customer: string; phone: string; channel: string; purpose: string; consented: boolean; source: string | null; at: string }[];
  consentTotals: { optedIn: number; stopped: number };
  notifications: { kind: string; total: number; unread: number }[];
};
const KIND: Record<string, string> = { earned: "BackPay earned", receipt: "Purchase confirmations", entry: "Gold Drop entries", win: "Prizes won", winner_announced: "Winner announced", offer: "New RETURNi Prices", announcement: "Merchant announcements" };

export default function AdminWhatsAppPage() {
  const { data, error } = useAdminData<Data>("admin_whatsapp_overview");
  return (
    <div>
      <PageHeader title="WhatsApp" note="Receipts are sent from the connected RETURNi WhatsApp by an admin. This page shows what happened." right={<Link href="/admin" className="rounded-xl bg-brand-green px-4 py-2.5 text-sm font-semibold text-white">Open receipts to send</Link>} />
      <ErrorBox text={error} />
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Messages sent" value={String(data.counts.sent)} note={`${data.counts.sent7} in the last 7 days`} />
            <Stat label="Waiting to send" value={String(data.counts.pending)} tone={data.counts.pending > 0 ? "warn" : undefined} />
            <Stat label="Not sent" value={String(data.counts.skipped)} note="Skipped, for example no consent" />
            <Stat label="WhatsApp opted in" value={String(data.consentTotals.optedIn)} note="Customers with current consent" />
            <Stat label="Stopped (STOP)" value={String(data.consentTotals.stopped)} note="Customers who withdrew consent" />
          </div>

          <h2 className="mb-2 mt-6 text-base font-semibold">Why messages were not sent</h2>
          <div className={cardCls}>
            {data.skipReasons.length === 0 ? <p className="text-sm text-muted">Every message was sent or is waiting.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">{data.skipReasons.map((s) => <li key={s.reason} className="flex justify-between py-1.5"><span>{s.reason}</span><b>{s.n}</b></li>)}</ul>
            )}
          </div>

          <h2 className="mb-2 mt-6 text-base font-semibold">Receipt messages (latest 100)</h2>
          <div className={cardCls + " !p-0"}>
            <Table head={["Queued", "Receipt", "Merchant", "Number", "Status", "Sent"]}>
              {data.outbox.map((o) => (
                <tr key={o.id}><td className={td}>{when(o.createdAt)}</td><td className={td}>{o.receiptNo ?? "-"}</td><td className={td}>{o.merchant ?? "-"}</td><td className={td}>{o.phone}</td><td className={td}><Badge v={o.status} />{o.reason && <span className="block text-xs text-muted">{o.reason}</span>}</td><td className={td}>{o.sentAt ? when(o.sentAt) : "-"}</td></tr>
              ))}
            </Table>
            {data.outbox.length === 0 && <Empty text="No receipt messages yet." />}
          </div>

          <h2 className="mb-2 mt-6 text-base font-semibold">In-app customer notifications</h2>
          <div className={cardCls}>
            {data.notifications.length === 0 ? <p className="text-sm text-muted">No notifications have been created yet.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">{data.notifications.map((n) => <li key={n.kind} className="flex justify-between py-1.5"><span>{KIND[n.kind] ?? n.kind}</span><span><b>{n.total}</b> created · {n.unread} unread</span></li>)}</ul>
            )}
          </div>

          <h2 className="mb-2 mt-6 text-base font-semibold">STOP / START consent records (latest 100)</h2>
          <div className={cardCls + " !p-0"}>
            <Table head={["When", "Customer", "Number", "Purpose", "Result", "Source"]}>
              {data.consents.map((c, i) => (
                <tr key={i}><td className={td}>{when(c.at)}</td><td className={td}>{c.customer}</td><td className={td}>{c.phone}</td><td className={td}>{c.purpose}</td><td className={td}><Badge v={c.consented ? "active" : "cancelled"} /> {c.consented ? "Consented" : "Stopped"}</td><td className={td}>{c.source ?? "-"}</td></tr>
              ))}
            </Table>
            {data.consents.length === 0 && <Empty text="No consent records yet." />}
          </div>

          <h2 className="mb-2 mt-6 text-base font-semibold">Not recorded yet</h2>
          <p className={cardCls + " text-sm text-muted"}>Failed webhook events and delivery receipts from WhatsApp are not stored in the database at the moment, and registration invitations are tracked inside the join links, so neither can be listed here. Storing webhook events is the next step if you move to automatic sending.</p>
        </>
      )}
    </div>
  );
}
