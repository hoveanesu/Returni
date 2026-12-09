import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Gift, Trophy, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import InstallButton from "@/components/customer/InstallButton";
import {
  firstName,
  initials,
  longDate,
  monthYear,
  shortDate,
  signedUsd,
  type Overview,
} from "@/lib/customer";

export default async function CustomerOverview() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_overview");
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        We could not load your account. Please try again.
      </p>
    );
  }
  const o = data as Overview | null;
  if (!o) redirect("/join");

  const first = firstName(o.name);

  return (
    <div className="space-y-4">
      <section className={`${card} flex items-center gap-4`}>
        <div className="flex size-16 shrink-0 items-center justify-center rounded-full bg-brand-green text-xl font-bold text-white">
          {initials(o.name)}
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold">
            {first ? "Hello, " + first + "!" : "Welcome!"}
          </h1>
          <span className="mt-1 inline-block rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-brand-green">
            RETURNi member
          </span>
          <p className="mt-1 text-xs text-muted">Since {monthYear(o.memberSince)}</p>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <section className={`${card} space-y-1`}>
          <p className="text-xs text-muted">Available BackPay</p>
          <div className="flex items-center justify-between">
            <p className="text-2xl font-bold">{usd(Number(o.backpayCents))}</p>
            <Wallet className="text-brand-green" size={26} aria-hidden="true" />
          </div>
        </section>
        <section className={`${card} space-y-1`}>
          <p className="text-xs text-muted">Gold Drop entries</p>
          <div className="flex items-center justify-between">
            <p className="text-2xl font-bold">{String(o.goldDropEntries).padStart(2, "0")}</p>
            <Trophy className="text-amber-500" size={26} aria-hidden="true" />
          </div>
          {o.nextDrawAt && (
            <p className="text-[11px] text-muted">Next draw {longDate(o.nextDrawAt)}</p>
          )}
        </section>
      </div>

      <section className="flex items-center justify-between rounded-2xl bg-brand-green p-5 text-white">
        <p className="text-lg font-bold leading-snug">
          Every purchase
          <br />
          deserves more.
        </p>
        <Gift size={44} aria-hidden="true" />
      </section>

      <InstallButton />

      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent Activity</h2>
          <Link
            href="/app/purchases"
            className="flex items-center text-sm font-medium text-brand-green"
          >
            View All <ChevronRight size={16} aria-hidden="true" />
          </Link>
        </div>
        {o.recent.length === 0 ? (
          <p className="text-sm text-muted">
            Your activity will appear here after your next purchase.
          </p>
        ) : (
          o.recent.map((a, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{a.title}</p>
                <p className="text-xs text-muted">{shortDate(a.at)}</p>
              </div>
              <p
                className={
                  "shrink-0 text-sm font-semibold " +
                  (a.kind === "backpay" && a.amountCents > 0 ? "text-brand-green" : "")
                }
              >
                {a.kind === "backpay"
                  ? signedUsd(Number(a.amountCents))
                  : usd(Number(a.amountCents))}
              </p>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
