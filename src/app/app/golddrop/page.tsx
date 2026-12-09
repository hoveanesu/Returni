import { redirect } from "next/navigation";
import { Crown, Trophy } from "lucide-react";
import Countdown from "@/components/customer/Countdown";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import { dateTime, longDate, type GoldDropData } from "@/lib/customer";

export default async function CustomerGoldDrop() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_golddrop");
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        We could not load Gold Drop. Please try again.
      </p>
    );
  }
  const g = data as GoldDropData | null;
  if (!g) redirect("/join");

  const myWins = g.winners.filter((w) => w.isMe);

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-brand-green p-5 text-white">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-white/80">Weekly Gold Drop</p>
            <p className="text-lg font-bold">Next draw</p>
          </div>
          <Trophy size={36} className="text-amber-300" aria-hidden="true" />
        </div>
        {g.nextDrawAt ? (
          <>
            <Countdown to={g.nextDrawAt} />
            <p className="text-xs text-white/80">Draw closes {longDate(g.nextDrawAt)}, 18:00</p>
          </>
        ) : (
          <p className="text-sm text-white/90">The next draw has not been scheduled yet.</p>
        )}
      </section>

      {myWins.length > 0 && (
        <section className={`${card} space-y-2 border-amber-300 bg-amber-50`}>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Crown size={18} className="text-amber-500" aria-hidden="true" />
            Congratulations!
          </h2>
          {myWins.map((w, i) => (
            <p key={i} className="text-sm">
              You won <b>{w.prize}</b> in the draw of {longDate(w.drawAt)}. Status:{" "}
              <b>{w.status}</b>. We will contact you on WhatsApp about collecting your prize.
            </p>
          ))}
        </section>
      )}

      <div className="grid grid-cols-2 gap-3">
        <section className={`${card} space-y-1`}>
          <p className="text-xs text-muted">Your entries this draw</p>
          <p className="text-2xl font-bold">{String(g.thisDrawEntries).padStart(2, "0")}</p>
          <p className="text-[11px] text-muted">{g.participants} players in this draw</p>
        </section>
        <section className={`${card} space-y-1`}>
          <p className="text-xs text-muted">Entries so far</p>
          <p className="text-2xl font-bold">{String(g.totalEntries).padStart(2, "0")}</p>
          <p className="text-[11px] text-muted">All draws</p>
        </section>
      </div>

      <section className={`${card} space-y-1`}>
        <h2 className="text-base font-semibold">How it works</h2>
        <p className="text-sm text-muted">
          Every purchase of {usd(100)} or more at a RETURNi business gives you one entry in the
          weekly draw. More purchases mean more chances. You can also earn up to 3 extra entries
          a week by inviting friends from the Engagement tab. A reversed purchase loses its entry.
        </p>
      </section>

      <section className={`${card} space-y-3`}>
        <h2 className="text-base font-semibold">Previous winners</h2>
        {g.winners.length === 0 ? (
          <p className="text-sm text-muted">
            No draws have been held yet. Winners appear here after each draw.
          </p>
        ) : (
          g.winners.map((w, i) => (
            <div
              key={i}
              className={
                "flex items-center gap-3 rounded-xl px-3 py-2 " +
                (w.isMe ? "bg-amber-50 ring-1 ring-amber-300" : "bg-surface-alt")
              }
            >
              <Trophy size={18} className="shrink-0 text-amber-500" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{w.name}</p>
                <p className="truncate text-xs text-muted">
                  {w.prize} - {longDate(w.drawAt)}
                </p>
              </div>
              {w.prizeValueCents !== null && (
                <p className="shrink-0 text-sm font-semibold text-brand-green">
                  {usd(Number(w.prizeValueCents))}
                </p>
              )}
            </div>
          ))
        )}
      </section>

      <section className={`${card} space-y-3`}>
        <h2 className="text-base font-semibold">My entries</h2>
        {g.entries.length === 0 ? (
          <p className="text-sm text-muted">
            Your entries will appear here after a purchase of {usd(100)} or more.
          </p>
        ) : (
          g.entries.map((e, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{e.merchantName}</p>
                <p className="text-xs text-muted">
                  {e.receiptNo
                    ? e.receiptNo + " - " + dateTime(e.at) + " - " + usd(Number(e.amountCents))
                    : dateTime(e.at)}
                </p>
              </div>
              <span
                className={
                  "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold " +
                  (e.status === "In next draw"
                    ? "bg-green-100 text-green-800"
                    : e.status === "Void"
                      ? "bg-red-100 text-red-700"
                      : "bg-surface-alt text-muted")
                }
              >
                {e.status}
              </span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
