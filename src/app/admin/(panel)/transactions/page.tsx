"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { dollars, useAdminData, when } from "@/lib/admin";
import { Badge, Block, Drawer, Empty, ErrorBox, KV, Notes, PageHeader, Pager, SearchInput, Table, td } from "@/components/admin/ui";
import { cardCls, inputCls } from "@/lib/ui";

type Row = { id: string; receiptNo: string; merchant: string; merchantId: string; customer: string; phone: string; totalCents: number; at: string; earnedCents: number; goldDrop: string; receiptStatus: string; status: string };
type Detail = {
  id: string; receiptNo: string; reference: string; totalCents: number; at: string; recordedAt: string; merchant: string; customer: string; customerId: string; phone: string;
  items: { name: string; qty: number; unitCents: number }[];
  ledger: { id: string; type: string; amountCents: number; description: string | null; at: string }[];
  redemptions: { code: string; amountCents: number; status: string }[];
  goldEntries: number;
  messages: { status: string; skipReason: string | null; createdAt: string; sentAt: string | null }[];
  notes: { id: string; note: string; at: string; author: string }[];
};
const SIZE = 25;

function TxDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: t, error, reload } = useAdminData<Detail>("admin_transaction_detail", { p_id: id });
  return (
    <Drawer open title={t ? `Transaction ${t.receiptNo}` : "Transaction"} onClose={onClose}>
      <ErrorBox text={error} />
      {!t ? <p className="text-sm text-muted">Loading…</p> : (
        <>
          <Block title="Summary">
            <dl>
              <KV label="Transaction ID" value={<span className="break-all font-mono text-xs">{t.id}</span>} />
              <KV label="Reference" value={<span className="break-all font-mono text-xs">{t.reference}</span>} />
              <KV label="Merchant" value={t.merchant} />
              <KV label="Customer" value={<Link className="underline" href={`/admin/customers?open=${t.customerId}`}>{t.customer} · {t.phone}</Link>} />
              <KV label="Amount" value={dollars(t.totalCents)} />
              <KV label="Sale time" value={when(t.at)} />
              <KV label="Recorded" value={when(t.recordedAt)} />
              <KV label="Gold Drop entries" value={String(t.goldEntries)} />
            </dl>
          </Block>
          <Block title="Items">
            <ul className="divide-y divide-sage/40 text-sm">
              {t.items.map((i, k) => <li key={k} className="flex justify-between py-1.5"><span>{i.qty} × {i.name}</span><span>{dollars(i.qty * i.unitCents)}</span></li>)}
            </ul>
          </Block>
          <Block title="BackPay ledger for this sale">
            {t.ledger.length === 0 ? <p className="text-sm text-muted">No ledger entries.</p> : (
              <ul className="divide-y divide-sage/40 text-sm">
                {t.ledger.map((l) => <li key={l.id} className="flex justify-between py-1.5"><span>{l.type}{l.description ? " · " + l.description : ""}<br /><span className="text-xs text-muted">{when(l.at)}</span></span><b>{dollars(l.amountCents)}</b></li>)}
              </ul>
            )}
            {t.redemptions.map((r) => <p key={r.code} className="mt-1 text-sm">Redemption {r.code}: {dollars(r.amountCents)} <Badge v={r.status} /></p>)}
          </Block>
          <Block title="Receipt message">
            {t.messages.length === 0 ? <p className="text-sm text-muted">No WhatsApp receipt was queued.</p> : (
              <ul className="text-sm">{t.messages.map((m, i) => <li key={i}><Badge v={m.status} /> {m.skipReason ? m.skipReason + " · " : ""}{when(m.sentAt ?? m.createdAt)}</li>)}</ul>
            )}
          </Block>
          <Notes entity="transaction" id={t.id} notes={t.notes} onAdded={reload} />
        </>
      )}
    </Drawer>
  );
}

export default function AdminTransactionsPage() {
  const [search, setSearch] = useState("");
  const [merchant, setMerchant] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(0); }, []);
  const { data: ms } = useAdminData<{ rows: { id: string; name: string }[] }>("admin_merchants", { p_limit: 200, p_offset: 0 });
  const { data, error, loading } = useAdminData<{ total: number; rows: Row[] }>("admin_transactions", {
    p_search: search, p_merchant: merchant || null, p_from: from || null, p_to: to || null, p_status: status, p_limit: SIZE, p_offset: page * SIZE,
  });
  const reset = (fn: () => void) => { fn(); setPage(0); };

  return (
    <div>
      <PageHeader title="Transactions" note="Every sale on RETURNi. Records here are read only." />
      <ErrorBox text={error} />
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchInput value={search} onChange={onSearch} placeholder="Receipt no., customer or number" />
        <select className={inputCls + " sm:max-w-[11rem]"} value={merchant} onChange={(e) => reset(() => setMerchant(e.target.value))} aria-label="Merchant">
          <option value="">All merchants</option>{(ms?.rows ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select className={inputCls + " sm:max-w-[9rem]"} value={status} onChange={(e) => reset(() => setStatus(e.target.value))} aria-label="Status">
          <option value="">Any status</option><option value="Completed">Completed</option><option value="Reversed">Reversed</option>
        </select>
        <input type="date" className={inputCls + " sm:max-w-[9.5rem]"} value={from} onChange={(e) => reset(() => setFrom(e.target.value))} aria-label="From date" />
        <input type="date" className={inputCls + " sm:max-w-[9.5rem]"} value={to} onChange={(e) => reset(() => setTo(e.target.value))} aria-label="To date" />
      </div>
      <div className={cardCls + " !p-0"}>
        <Table head={["Receipt", "Merchant", "Customer", "Amount", "Date", "BackPay", "Gold Drop", "Receipt msg", "Status"]}>
          {(data?.rows ?? []).map((r) => (
            <tr key={r.id} className="cursor-pointer hover:bg-surface-alt/60" onClick={() => setOpen(r.id)}>
              <td className={td}><button type="button" className="font-medium underline" onClick={() => setOpen(r.id)}>{r.receiptNo}</button></td>
              <td className={td}>{r.merchant}</td>
              <td className={td}>{r.customer}<br /><span className="text-xs text-muted">{r.phone}</span></td>
              <td className={td}>{dollars(r.totalCents)}</td>
              <td className={td}>{when(r.at)}</td>
              <td className={td}>{dollars(r.earnedCents)}</td>
              <td className={td}><Badge v={r.goldDrop} /></td>
              <td className={td}><Badge v={r.receiptStatus} /></td>
              <td className={td}><Badge v={r.status} /></td>
            </tr>
          ))}
        </Table>
        {!loading && data && data.rows.length === 0 && <Empty text="No transactions match." />}
        <Pager total={data?.total ?? 0} page={page} size={SIZE} onPage={setPage} />
      </div>
      {open && <TxDrawer key={open} id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
