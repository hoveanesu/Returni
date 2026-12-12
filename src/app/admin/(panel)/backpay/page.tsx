"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { dollars, useAdminData, when } from "@/lib/admin";
import { Badge, Empty, ErrorBox, PageHeader, Pager, SearchInput, Stat, Table, td } from "@/components/admin/ui";
import { cardCls, inputCls } from "@/lib/ui";

type Overview = {
  merchants: { id: string; name: string; issuedCents: number; redeemedCents: number; reversedCents: number; liabilityCents: number }[];
  netLedgerCents: number; issuedCents: number; redeemedCents: number; reversedCents: number;
  checks: { negativeBalances: number; salesWithoutEarn: number; redemptionsWithoutLedger: number; entriesOnClosedMerchants: number };
};
type Totals = { outstandingCents: number; expiredCents: number };
type LRow = { id: string; type: string; amountCents: number; merchant: string; customer: string; customerId: string; phone: string; receiptNo: string | null; receiptId: string | null; description: string | null; at: string; expiresAt: string | null };
const SIZE = 25;

const CHECKS: [keyof Overview["checks"], string, string][] = [
  ["negativeBalances", "Customers with a negative BackPay balance", "A balance should never go below zero."],
  ["salesWithoutEarn", "Sales with no BackPay earn entry", "The merchant's rate is above zero but no BackPay was recorded."],
  ["redemptionsWithoutLedger", "Completed redemptions with no ledger entry", "A redemption was completed without taking BackPay from the ledger."],
  ["entriesOnClosedMerchants", "Ledger entries on closed merchants", "BackPay still held at businesses that are closed."],
];

export default function AdminBackPayPage() {
  const { data: o, error } = useAdminData<Overview>("admin_backpay_overview");
  const { data: t } = useAdminData<Totals>("admin_backpay_totals");
  const [type, setType] = useState("");
  const [merchant, setMerchant] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const onSearch = useCallback((v: string) => { setSearch(v); setPage(0); }, []);
  const { data: l, loading } = useAdminData<{ total: number; rows: LRow[] }>("admin_backpay_ledger", { p_type: type, p_merchant: merchant || null, p_search: search, p_limit: SIZE, p_offset: page * SIZE });

  return (
    <div>
      <PageHeader title="BackPay" note="Money owed to customers. The ledger is append-only: nobody can edit or delete a record, including admins." />
      <ErrorBox text={error} />
      {o && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Issued" value={dollars(o.issuedCents)} />
            <Stat label="Redeemed" value={dollars(o.redeemedCents)} />
            <Stat label="Reversed" value={dollars(o.reversedCents)} note="Taken back when a sale is reversed" />
            <Stat label="Outstanding liability" value={t ? dollars(t.outstandingCents) : "…"} note="Still spendable by customers" tone="warn" />
            <Stat label="Expired" value={t ? dollars(t.expiredCents) : "…"} note="Worked out: issued less used, reversed and outstanding" />
          </div>

          <h2 className="mb-2 mt-6 text-base font-semibold">Discrepancy checks</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {CHECKS.map(([k, title, why]) => (
              <div key={k} className={`${cardCls} !p-4 ${o.checks[k] > 0 ? "border-amber-400" : ""}`}>
                <p className="text-sm font-semibold">{title}</p>
                <p className={`text-2xl font-bold ${o.checks[k] > 0 ? "text-amber-700" : "text-brand-green"}`}>{o.checks[k]}</p>
                <p className="text-xs text-muted">{why}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">A number above zero means something needs a look. Open the ledger below or the customer to investigate, and record what you find as a note on the customer or transaction.</p>

          <h2 className="mb-2 mt-6 text-base font-semibold">Liability by merchant</h2>
          <div className={cardCls + " !p-0"}>
            <Table head={["Merchant", "Issued", "Redeemed", "Reversed", "Owed to customers"]}>
              {o.merchants.map((m) => (
                <tr key={m.id}><td className={td + " font-medium"}>{m.name}</td><td className={td}>{dollars(m.issuedCents)}</td><td className={td}>{dollars(m.redeemedCents)}</td><td className={td}>{dollars(m.reversedCents)}</td><td className={td + " font-semibold"}>{dollars(m.liabilityCents)}</td></tr>
              ))}
            </Table>
            {o.merchants.length === 0 && <Empty text="No BackPay has been issued yet." />}
          </div>
        </>
      )}

      <h2 className="mb-2 mt-6 text-base font-semibold">Ledger activity</h2>
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchInput value={search} onChange={onSearch} placeholder="Customer name or number" />
        <select className={inputCls + " sm:max-w-[9rem]"} value={type} onChange={(e) => { setType(e.target.value); setPage(0); }} aria-label="Entry type">
          <option value="">All types</option><option value="earn">Earn</option><option value="redeem">Redeem</option><option value="reverse">Reverse</option><option value="adjust">Adjust</option><option value="expire">Expire</option>
        </select>
        <select className={inputCls + " sm:max-w-[11rem]"} value={merchant} onChange={(e) => { setMerchant(e.target.value); setPage(0); }} aria-label="Merchant">
          <option value="">All merchants</option>{(o?.merchants ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      <div className={cardCls + " !p-0"}>
        <Table head={["When", "Type", "Amount", "Merchant", "Customer", "Receipt", "Expires"]}>
          {(l?.rows ?? []).map((r) => (
            <tr key={r.id}>
              <td className={td}>{when(r.at)}</td>
              <td className={td}><Badge v={r.type === "earn" ? "active" : r.type === "reverse" ? "reversed" : "pending"} /> {r.type}</td>
              <td className={td + ` font-semibold ${r.amountCents < 0 ? "text-red-700" : "text-brand-green"}`}>{dollars(r.amountCents)}</td>
              <td className={td}>{r.merchant}</td>
              <td className={td}><Link className="underline" href={`/admin/customers?open=${r.customerId}`}>{r.customer}</Link><br /><span className="text-xs text-muted">{r.phone}</span></td>
              <td className={td}>{r.receiptNo ?? "-"}</td>
              <td className={td}>{r.expiresAt ? when(r.expiresAt) : "-"}</td>
            </tr>
          ))}
        </Table>
        {!loading && l && l.rows.length === 0 && <Empty text="No ledger entries match." />}
        <Pager total={l?.total ?? 0} page={page} size={SIZE} onPage={setPage} />
      </div>
    </div>
  );
}
