import { redirect } from "next/navigation";
import { Tag } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import { longDate, type PriceOffer } from "@/lib/customer";

function Status({ o }: { o: PriceOffer }) {
  if (o.status === "ready") {
    return (
      <p className="rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-brand-green">
        You can unlock this now. Ask for it at the till.
      </p>
    );
  }
  if (o.status === "needs_purchases") {
    return (
      <p className="rounded-lg bg-surface-alt px-3 py-2 text-xs text-muted">
        For customers with 10 or more purchases. You have {o.purchases}.
      </p>
    );
  }
  const missing = Math.max(0, o.backpayCents - o.balanceCents);
  const pct = o.backpayCents > 0 ? Math.min(100, (o.balanceCents / o.backpayCents) * 100) : 100;
  return (
    <div className="space-y-1">
      <div className="h-2 overflow-hidden rounded-full bg-surface-alt">
        <div className="h-full rounded-full bg-brand-green" style={{ width: pct + "%" }} />
      </div>
      <p className="text-xs text-muted">
        {usd(o.balanceCents)} of {usd(o.backpayCents)} BackPay. {usd(missing)} more to unlock.
      </p>
    </div>
  );
}

export default async function PricesPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_prices");
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        We could not load RETURNi Prices. Please try again.
      </p>
    );
  }
  if (data === null) redirect("/join");
  const offers = data as PriceOffer[];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">RETURNi Prices</h1>
        <Tag className="text-brand-green" size={22} aria-hidden="true" />
      </div>
      <p className="text-sm text-muted">
        Use your BackPay to unlock better prices at businesses you have bought from.
      </p>

      {offers.length === 0 ? (
        <section className={card}>
          <p className="text-sm text-muted">
            No RETURNi Prices are available from your businesses right now.
          </p>
        </section>
      ) : (
        offers.map((o) => (
          <section key={o.offerId} className={`${card} space-y-3`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-xs text-muted">{o.merchantName}</p>
                <h2 className="text-base font-semibold">{o.product}</h2>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-lg font-bold text-brand-green">{usd(Number(o.returniCents))}</p>
                <p className="text-xs text-muted line-through">{usd(Number(o.standardCents))}</p>
              </div>
            </div>
            <p className="text-xs text-muted">
              Uses {usd(Number(o.backpayCents))} BackPay
              {o.endsAt ? " - until " + longDate(new Date(new Date(o.endsAt).getTime() - 1000).toISOString()) : ""}
              {o.left !== null ? " - " + o.left + " left" : ""}
            </p>
            <Status o={o} />
          </section>
        ))
      )}
    </div>
  );
}
