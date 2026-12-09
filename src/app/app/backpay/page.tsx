import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Crown, Wallet } from "lucide-react";
import LeaderboardToggle from "@/components/customer/LeaderboardToggle";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import { longDate, shortDate, signedUsd, type BackPayData, type Leaderboard } from "@/lib/customer";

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

  // A leaderboard problem must not hide the rest of the BackPay page.
  const lbRes = await supabase.rpc("customer_leaderboard");
  const lb = lbRes.error ? null : (lbRes.data as Leaderboard | null);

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
          <h2 className="text-base font-semibold">Leaderboard</h2>
          <Crown className="text-amber-500" size={20} aria-hidden="true" />
        </div>
        {!lb ? (
          <p className="text-sm text-muted">The leaderboard is not available right now.</p>
        ) : (
          <>
            <p className="text-xs text-muted">
              Ranked by total BackPay earned across all businesses.
            </p>
            {lb.me.rank === null ? (
              <p className="rounded-xl bg-surface-alt px-3 py-2 text-sm">
                Earn BackPay on a purchase to join the leaderboard.
              </p>
            ) : (
              <p className="rounded-xl bg-surface-alt px-3 py-2 text-sm">
                You are <b>#{lb.me.rank}</b> of {lb.participants} with{" "}
                <b className="text-brand-green">{usd(Number(lb.me.earnedCents))}</b> earned.
              </p>
            )}
            {lb.top.length > 0 && (
              <ol className="space-y-1.5">
                {lb.top.map((r) => (
                  <li
                    key={r.rank + r.name + r.earnedCents}
                    className={
                      "flex items-center gap-3 rounded-xl px-3 py-2 " +
                      (r.isMe ? "bg-green-50 ring-1 ring-brand-green/40" : "bg-surface-alt")
                    }
                  >
                    <span
                      className={
                        "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold " +
                        (r.rank === 1 ? "bg-amber-400 text-white" : "bg-white text-brand-navy")
                      }
                    >
                      {r.rank}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.name}</span>
                    <span className="shrink-0 text-sm font-semibold text-brand-green">
                      {usd(Number(r.earnedCents))}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <LeaderboardToggle visible={lb.me.visible} />
          </>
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
