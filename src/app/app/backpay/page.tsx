import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import { longDate, shortDate, signedUsd, type BackPayData } from "@/lib/customer";

const KIND_LABEL: Record<string, string> = {
  earn: "BackPay earned",
  redeem: "BackPay used",
  reverse: "BackPay reversed",
};

export default async function CustomerBackPay() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_backpay");
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        We could not load your BackPay. Please try again.
      </p>
    );
  }
  const b = data as BackPayData | null;
  if (!b) redirect("/join");

  return (
    <div className="space-y-4">
      <section className="flex items-center justify-between rounded-2xl bg-brand-green p-5 text-white">
        <div>
          <p className="text-sm">Your BackPay Balance</p>
          <p className="text-4xl font-bold">{usd(Number(b.balanceCents))}</p>
        </div>
        <Wallet size={44} aria-hidden="true" />
      </section>

      <section className={`${card} space-y-2`}>
        <h2 className="text-base font-semibold">BackPay Summary</h2>
        <div className="flex justify-between text-sm">
          <span>Total earned</span>
          <span className="font-semibold">{usd(Number(b.earnedCents))}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span>Total redeemed</span>
          <span className="font-semibold">{usd(Number(b.redeemedCents))}</span>
        </div>
      </section>

      <section className={`${card} space-y-3`}>
        <h2 className="text-base font-semibold">By business</h2>
        {b.merchants.length === 0 ? (
          <p className="text-sm text-muted">Your BackPay will appear here after a purchase.</p>
        ) : (
          b.merchants.map((m) => (
            <div
              key={m.merchantId}
              className="flex items-center justify-between rounded-xl bg-surface-alt px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{m.merchantName}</p>
                <p className="text-xs text-muted">
                  Earned {usd(Number(m.earnedCents))} - Used {usd(Number(m.redeemedCents))}
                </p>
              </div>
              <p className="shrink-0 text-sm font-bold text-brand-green">
                {usd(Number(m.balanceCents))}
              </p>
            </div>
          ))
        )}
      </section>

      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">History</h2>
          <Link
            href="/app/purchases"
            className="flex items-center text-sm font-medium text-brand-green"
          >
            My Purchases <ChevronRight size={16} aria-hidden="true" />
          </Link>
        </div>
        {b.history.length === 0 ? (
          <p className="text-sm text-muted">No BackPay activity yet.</p>
        ) : (
          b.history.map((h, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {KIND_LABEL[h.kind] ?? "BackPay adjustment"} - {h.merchantName}
                </p>
                <p className="text-xs text-muted">
                  {shortDate(h.at)}
                  {h.kind === "earn" && h.expiresAt ? " - expires " + longDate(h.expiresAt) : ""}
                </p>
              </div>
              <p
                className={
                  "shrink-0 text-sm font-semibold " +
                  (Number(h.amountCents) > 0 ? "text-brand-green" : "")
                }
              >
                {signedUsd(Number(h.amountCents))}
              </p>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
