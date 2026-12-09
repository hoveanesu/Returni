import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import { dateTime, initials, type Purchase } from "@/lib/customer";

export default async function PurchasesPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_purchases", { p_limit: 50 });
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        We could not load your purchases. Please try again.
      </p>
    );
  }
  if (data === null) redirect("/join");
  const purchases = data as Purchase[];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Link href="/app" aria-label="Back" className="text-muted">
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
        <h1 className="text-xl font-bold">My Purchases</h1>
      </div>

      {purchases.length === 0 ? (
        <section className={card}>
          <p className="text-sm text-muted">Your purchases will appear here.</p>
        </section>
      ) : (
        purchases.map((p) => (
          <details key={p.receiptNo + p.at} className={card}>
            <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-alt text-sm font-bold text-brand-navy">
                {initials(p.merchantName)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{p.merchantName}</p>
                <p className="text-xs text-muted">
                  {p.receiptNo} - {dateTime(p.at)}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold">{usd(Number(p.totalCents))}</p>
                {Number(p.earnedCents) > 0 && (
                  <p className="text-xs font-medium text-brand-green">
                    +{usd(Number(p.earnedCents))} BackPay
                  </p>
                )}
              </div>
              <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden="true" />
            </summary>

            <div className="mt-3 space-y-1 border-t border-sage/40 pt-3 text-sm">
              <p className="text-xs font-semibold text-muted">Digital receipt</p>
              {p.items.map((it, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {it.qty > 1 ? it.qty + " x " : ""}
                    {it.name}
                  </span>
                  <span className="shrink-0">{usd(it.qty * Number(it.unitCents))}</span>
                </div>
              ))}
              {Number(p.discountCents) > 0 && (
                <div className="flex justify-between text-brand-green">
                  <span>Discount</span>
                  <span>-{usd(Number(p.discountCents))}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-sage/40 pt-1 font-semibold">
                <span>Total</span>
                <span>{usd(Number(p.totalCents))}</span>
              </div>
              {Number(p.redeemedCents) > 0 && (
                <p className="text-xs text-muted">BackPay used: {usd(Number(p.redeemedCents))}</p>
              )}
              {p.reversed && (
                <p className="text-xs text-amber-700">This purchase was reversed.</p>
              )}
            </div>
          </details>
        ))
      )}
    </div>
  );
}
