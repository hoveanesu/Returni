"use client";

import { useCallback, useState } from "react";
import { adminAction, dayOnly, dollars, useAdminData, when } from "@/lib/admin";
import { Badge, Empty, ErrorBox, PageHeader, SearchInput, Stat, Table, td } from "@/components/admin/ui";
import { btnGhost, cardCls, inputCls } from "@/lib/ui";

type Offer = { id: string; title: string; merchant: string; active: boolean; standardCents: number | null; returniCents: number | null; backpayCents: number; startsAt: string | null; endsAt: string | null; state: string; redemptions: number; notes: { note: string }[] };
type Data = {
  summary: { active: number; expired: number; switchedOff: number; redemptions: number; redeemedCents: number };
  rows: Offer[];
  recentRedemptions: { code: string; merchant: string; offer: string; customer: string; amountCents: number; status: string; at: string }[];
};

export default function AdminPricesPage() {
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState("");
  const onSearch = useCallback((v: string) => setSearch(v), []);
  const { data, error, loading, reload } = useAdminData<Data>("admin_offers", { p_filter: filter, p_search: search, p_limit: 100, p_offset: 0 });

  async function toggle(o: Offer) {
    const reason = window.prompt(`Why are you switching this offer ${o.active ? "off" : "back on"}? (required)`);
    if (!reason) return;
    const e = await adminAction("admin_set_offer_active", { p_id: o.id, p_active: !o.active, p_reason: reason });
    if (e) return setMsg(e);
    setMsg("");
    reload();
  }

  return (
    <div>
      <PageHeader title="RETURNi Prices" note="Monitor merchant offers and redemptions. Switching an offer off is recorded with your reason." />
      <ErrorBox text={error || msg} />
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Active offers" value={String(data.summary.active)} />
          <Stat label="Expired" value={String(data.summary.expired)} />
          <Stat label="Switched off" value={String(data.summary.switchedOff)} />
          <Stat label="Redemptions" value={String(data.summary.redemptions)} />
          <Stat label="BackPay redeemed" value={dollars(data.summary.redeemedCents)} />
        </div>
      )}
      <p className="mb-3 text-xs text-muted">There is no customer reporting feature for offers yet, so nothing is marked as reported. If a customer complains, find the offer here and add the details in the reason when switching it off.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchInput value={search} onChange={onSearch} placeholder="Search offer or merchant" />
        <select className={inputCls + " sm:max-w-[10rem]"} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter">
          <option value="">All offers</option><option value="active">Active</option><option value="expired">Expired</option><option value="off">Switched off</option>
        </select>
      </div>
      <div className={cardCls + " !p-0"}>
        <Table head={["Offer", "Merchant", "State", "Standard", "RETURNi price", "BackPay needed", "Runs", "Redeemed", ""]}>
          {(data?.rows ?? []).map((o) => (
            <tr key={o.id}>
              <td className={td + " font-medium"}>{o.title}{o.notes.length > 0 && <span className="block text-xs font-normal text-muted">Note: {o.notes[0].note}</span>}</td>
              <td className={td}>{o.merchant}</td>
              <td className={td}><Badge v={o.state} /></td>
              <td className={td}>{dollars(o.standardCents)}</td>
              <td className={td}>{dollars(o.returniCents)}</td>
              <td className={td}>{dollars(o.backpayCents)}</td>
              <td className={td}>{o.startsAt ? dayOnly(o.startsAt) : "-"} to {o.endsAt ? dayOnly(o.endsAt) : "-"}</td>
              <td className={td}>{o.redemptions}</td>
              <td className={td}><button type="button" className={btnGhost + " !py-1 text-xs"} onClick={() => toggle(o)}>{o.active ? "Switch off" : "Switch on"}</button></td>
            </tr>
          ))}
        </Table>
        {!loading && data && data.rows.length === 0 && <Empty text="No offers match." />}
      </div>

      <h2 className="mb-2 mt-6 text-base font-semibold">Recent redemptions</h2>
      <div className={cardCls + " !p-0"}>
        <Table head={["When", "Code", "Offer", "Merchant", "Customer", "BackPay", "Status"]}>
          {(data?.recentRedemptions ?? []).map((r) => (
            <tr key={r.code}><td className={td}>{when(r.at)}</td><td className={td + " font-mono text-xs"}>{r.code}</td><td className={td}>{r.offer}</td><td className={td}>{r.merchant}</td><td className={td}>{r.customer}</td><td className={td}>{dollars(r.amountCents)}</td><td className={td}><Badge v={r.status} /></td></tr>
          ))}
        </Table>
        {data && data.recentRedemptions.length === 0 && <Empty text="No redemptions yet." />}
      </div>
    </div>
  );
}
