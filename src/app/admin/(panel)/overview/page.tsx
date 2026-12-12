"use client";

import Link from "next/link";
import { dollars, useAdminData, when } from "@/lib/admin";
import { BarChart, ErrorBox, PageHeader, Stat } from "@/components/admin/ui";
import { cardCls } from "@/lib/ui";

type Overview = {
  customers: number; customersAll: number; merchantsActive: number; merchantsPending: number; merchantsAll: number;
  sales: number; valueCents: number; backpayIssuedCents: number; backpayOutstandingCents: number; goldEntries: number;
  activeOffers: number; subscriptionRevenueCents: number; activeSubscriptions: number; messagesSent: number; messagesWaiting: number;
  series: { month: string; customers: number; merchants: number; sales: number; valueCents: number; backpayCents: number }[];
  recent: { kind: string; at: string; text: string; amountCents: number | null }[];
};

const n = (x: number) => x.toLocaleString("en-US");

export default function AdminOverviewPage() {
  const { data: d, error, loading } = useAdminData<Overview>("admin_overview");
  if (loading && !d) return <PageHeader title="Overview" note="Loading…" />;
  if (!d) return (<><PageHeader title="Overview" /><ErrorBox text={error || "No data."} /></>);

  return (
    <div>
      <PageHeader title="Overview" note="Live figures from the RETURNi database." />
      <ErrorBox text={error} />
      {(d.merchantsPending > 0 || d.messagesWaiting > 0) && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          {d.merchantsPending > 0 && <Link href="/admin/merchants" className="rounded-xl bg-amber-100 px-3 py-2 font-medium text-amber-900">{d.merchantsPending} merchant{d.merchantsPending === 1 ? "" : "s"} waiting for approval</Link>}
          {d.messagesWaiting > 0 && <Link href="/admin" className="rounded-xl bg-amber-100 px-3 py-2 font-medium text-amber-900">{d.messagesWaiting} receipt{d.messagesWaiting === 1 ? "" : "s"} waiting to be sent</Link>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Registered customers" value={n(d.customers)} note={`${n(d.customersAll)} including not yet registered`} />
        <Stat label="Active merchants" value={n(d.merchantsActive)} note={`${n(d.merchantsAll)} in total`} />
        <Stat label="Sales processed" value={n(d.sales)} />
        <Stat label="Transaction value" value={dollars(d.valueCents)} note="USD" />
        <Stat label="BackPay issued" value={dollars(d.backpayIssuedCents)} />
        <Stat label="BackPay owed to customers" value={dollars(d.backpayOutstandingCents)} note="Outstanding liability, not yet expired" tone="warn" />
        <Stat label="Gold Drop entries" value={n(d.goldEntries)} />
        <Stat label="Active RETURNi Prices" value={n(d.activeOffers)} />
        <Stat label="Monthly subscription revenue" value={dollars(d.subscriptionRevenueCents)} note={`${d.activeSubscriptions} active plan${d.activeSubscriptions === 1 ? "" : "s"}; amounts counted as monthly`} />
        <Stat label="WhatsApp messages sent" value={n(d.messagesSent)} note={`${d.messagesWaiting} waiting`} />
      </div>

      <h2 className="mb-2 mt-6 text-base font-semibold">Growth, last 6 months</h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <BarChart title="Sales value (USD)" data={d.series.map((s) => ({ label: s.month, value: s.valueCents / 100 }))} format={(x) => "$" + Math.round(x).toLocaleString("en-US")} />
        <BarChart title="Number of sales" data={d.series.map((s) => ({ label: s.month, value: s.sales }))} />
        <BarChart title="New registered customers" data={d.series.map((s) => ({ label: s.month, value: s.customers }))} />
        <BarChart title="BackPay issued (USD)" data={d.series.map((s) => ({ label: s.month, value: s.backpayCents / 100 }))} format={(x) => "$" + x.toFixed(0)} />
      </div>

      <h2 className="mb-2 mt-6 text-base font-semibold">Recent activity</h2>
      <div className={cardCls + " !p-0"}>
        {d.recent.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted">Nothing has happened yet.</p> : (
          <ul className="divide-y divide-sage/40">
            {d.recent.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>{r.text}</span>
                <span className="shrink-0 text-right text-xs text-muted">
                  {r.amountCents != null && <span className="mr-2 font-semibold text-brand-navy">{dollars(r.amountCents)}</span>}
                  {when(r.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
