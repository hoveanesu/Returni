"use client";

import { useCallback, useEffect, useState } from "react";
import { dayOnly, dollars, useAdminData, when } from "@/lib/admin";
import { Badge, Block, Drawer, Empty, ErrorBox, KV, Notes, PageHeader, Pager, SearchInput, Table, td } from "@/components/admin/ui";
import { cardCls } from "@/lib/ui";

type Row = { id: string; name: string; phone: string; registered: boolean; createdAt: string; purchases: number; spendCents: number; lastPurchaseAt: string | null };
type Detail = {
  id: string; name: string; phone: string; registered: boolean; createdAt: string; whatsappOptIn: boolean; marketingOptIn: boolean;
  purchases: { id: string; receiptNo: string; merchant: string; totalCents: number; at: string }[];
  balances: { merchant: string; balanceCents: number; earnedCents: number; usedCents: number }[];
  ledger: { id: string; type: string; amountCents: number; merchant: string; description: string | null; at: string; expiresAt: string | null }[];
  goldEntries: { id: string; at: string; drawAt: string; source: string; status: string }[];
  wins: { id: string; prize: string | null; status: string; at: string }[];
  consents: { channel: string; purpose: string; consented: boolean; source: string | null; at: string }[];
  notes: { id: string; note: string; at: string; author: string }[];
};
const SIZE = 25;

function CustomerDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: c, error, reload } = useAdminData<Detail>("admin_customer_detail", { p_id: id });
  return (
    <Drawer open title={c?.name ?? "Customer"} onClose={onClose}>
      <ErrorBox text={error} />
      {!c ? <p className="text-sm text-muted">Loading…</p> : (
        <>
          <Block title="Profile">
            <dl>
              <KV label="WhatsApp number" value={c.phone} />
              <KV label="App account" value={<Badge v={c.registered ? "active" : "pending"} />} />
              <KV label="Joined" value={dayOnly(c.createdAt)} />
              <KV label="WhatsApp messages" value={c.whatsappOptIn ? "Allowed" : "Not allowed"} />
              <KV label="Marketing" value={c.marketingOptIn ? "Allowed" : "Not allowed"} />
            </dl>
            <p className="mt-2 text-xs text-muted">Passwords and sign-in details are never shown here.</p>
          </Block>
          <Block title="BackPay by merchant">
            {c.balances.length === 0 ? <p className="text-sm text-muted">No BackPay yet.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">
                {c.balances.map((b) => <li key={b.merchant} className="flex justify-between py-1.5"><span>{b.merchant}</span><span>Balance <b>{dollars(b.balanceCents)}</b> · earned {dollars(b.earnedCents)} · used {dollars(b.usedCents)}</span></li>)}
              </ul>
            )}
          </Block>
          <Block title={`Purchases (latest ${c.purchases.length})`}>
            {c.purchases.length === 0 ? <p className="text-sm text-muted">No purchases.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">
                {c.purchases.map((p) => <li key={p.id} className="flex justify-between gap-2 py-1.5"><span>{p.receiptNo} · {p.merchant}<br /><span className="text-xs text-muted">{when(p.at)}</span></span><b>{dollars(p.totalCents)}</b></li>)}
              </ul>
            )}
          </Block>
          <Block title="BackPay ledger (read only)">
            {c.ledger.length === 0 ? <p className="text-sm text-muted">No entries.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">
                {c.ledger.map((l) => <li key={l.id} className="flex justify-between gap-2 py-1.5"><span><Badge v={l.type === "earn" ? "active" : "pending"} /> {l.type} · {l.merchant}<br /><span className="text-xs text-muted">{when(l.at)}{l.description ? " · " + l.description : ""}</span></span><b className={l.amountCents < 0 ? "text-red-700" : "text-brand-green"}>{dollars(l.amountCents)}</b></li>)}
              </ul>
            )}
          </Block>
          <Block title="Gold Drop">
            {c.goldEntries.length === 0 && c.wins.length === 0 ? <p className="text-sm text-muted">No entries.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">
                {c.wins.map((w) => <li key={w.id} className="flex justify-between py-1.5"><span>Won {w.prize ?? "a prize"} · {dayOnly(w.at)}</span><Badge v={w.status} /></li>)}
                {c.goldEntries.map((g) => <li key={g.id} className="flex justify-between py-1.5"><span>Entry for draw {dayOnly(g.drawAt)} ({g.source})</span><Badge v={g.status} /></li>)}
              </ul>
            )}
          </Block>
          <Block title="Consent records">
            {c.consents.length === 0 ? <p className="text-sm text-muted">None recorded.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">
                {c.consents.map((x, i) => <li key={i} className="flex justify-between gap-2 py-1.5"><span>{x.channel} · {x.purpose}<br /><span className="text-xs text-muted">{when(x.at)}{x.source ? " · " + x.source : ""}</span></span><Badge v={x.consented ? "active" : "cancelled"} /></li>)}
              </ul>
            )}
          </Block>
          <Notes entity="customer" id={c.id} notes={c.notes} onAdded={reload} />
        </>
      )}
    </Drawer>
  );
}

export default function AdminCustomersPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(0); }, []);
  const { data, error, loading } = useAdminData<{ total: number; rows: Row[] }>("admin_customers", { p_search: search, p_limit: SIZE, p_offset: page * SIZE });

  // links from other pages open a customer directly: /admin/customers?open=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("open");
    if (id) setOpen(id);
  }, []);

  return (
    <div>
      <PageHeader title="Customers" note="Search by name or WhatsApp number to investigate an account." />
      <ErrorBox text={error} />
      <div className="mb-3"><SearchInput value={search} onChange={onSearch} placeholder="Search name or WhatsApp number" /></div>
      <div className={cardCls + " !p-0"}>
        <Table head={["Customer", "WhatsApp", "Account", "Purchases", "Spent", "Last purchase", "Joined"]}>
          {(data?.rows ?? []).map((r) => (
            <tr key={r.id} className="cursor-pointer hover:bg-surface-alt/60" onClick={() => setOpen(r.id)}>
              <td className={td}><button type="button" className="text-left font-medium underline" onClick={() => setOpen(r.id)}>{r.name}</button></td>
              <td className={td}>{r.phone}</td>
              <td className={td}><Badge v={r.registered ? "active" : "pending"} /></td>
              <td className={td}>{r.purchases}</td>
              <td className={td}>{dollars(r.spendCents)}</td>
              <td className={td}>{r.lastPurchaseAt ? dayOnly(r.lastPurchaseAt) : "-"}</td>
              <td className={td}>{dayOnly(r.createdAt)}</td>
            </tr>
          ))}
        </Table>
        {!loading && data && data.rows.length === 0 && <Empty text="No customers match." />}
        <Pager total={data?.total ?? 0} page={page} size={SIZE} onPage={setPage} />
      </div>
      {open && <CustomerDrawer key={open} id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
