import { redirect } from "next/navigation";
import { Bell, Gift, Megaphone } from "lucide-react";
import InviteCard from "@/components/customer/InviteCard";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import { longDate, shortDate, type Engagement } from "@/lib/customer";

type Promo = Engagement["promotions"][number];
type Note = Engagement["notifications"][number];

function promoLine(p: Promo): string {
  const what =
    p.type === "BackPay Boost"
      ? "Earn " + p.boostPct + "% BackPay"
      : p.discountPct + "% off " + (p.products.toLowerCase() === "all products" ? "everything" : p.products);
  return what + " - until " + longDate(p.endsOn + "T12:00:00Z");
}

function PromoRow({ p }: { p: Promo }) {
  return (
    <div className="rounded-xl bg-surface-alt px-3 py-2">
      <p className="truncate text-sm font-semibold">{p.name}</p>
      <p className="truncate text-xs text-muted">
        {p.merchantName} - {promoLine(p)}
      </p>
    </div>
  );
}

function NoteRow({ n }: { n: Note }) {
  const amount = n.amountCents !== null ? " " + usd(Number(n.amountCents)) : "";
  return (
    <li className="flex items-baseline justify-between gap-3 py-1.5">
      <p className="min-w-0 truncate text-sm">
        <span className="font-medium">
          {n.title}
          {amount}
        </span>
        <span className="text-muted"> - {n.detail}</span>
      </p>
      <span className="shrink-0 text-xs text-muted">
        {n.kind === "expiring" ? "Now" : shortDate(n.at)}
      </span>
    </li>
  );
}

export default async function CustomerEngagement() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_engagement");
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        We could not load this page. Please try again.
      </p>
    );
  }
  const e = data as Engagement | null;
  if (!e) redirect("/join");

  const promosShown = e.promotions.slice(0, 3);
  const promosMore = e.promotions.slice(3);
  const notesShown = e.notifications.slice(0, 4);
  const notesMore = e.notifications.slice(4);

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-brand-green p-5 text-white">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold">Invite a friend</h1>
            <p className="text-xs text-white/85">
              Earn a Gold Drop entry for each of your first {e.invite.perWeek} invites every week.
            </p>
          </div>
          <Gift size={32} aria-hidden="true" />
        </div>
        <InviteCard code={e.inviteCode} used={e.invite.used} perWeek={e.invite.perWeek} />
      </section>

      <section className={`${card} space-y-2`}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Offers and promotions</h2>
          <Megaphone size={18} className="text-brand-green" aria-hidden="true" />
        </div>
        {e.promotions.length === 0 ? (
          <p className="text-sm text-muted">
            No promotions from your businesses right now. Check the Prices tab for RETURNi Prices.
          </p>
        ) : (
          <>
            {promosShown.map((p) => (
              <PromoRow key={p.id} p={p} />
            ))}
            {promosMore.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-brand-green">
                  Show {promosMore.length} more
                </summary>
                <div className="mt-2 space-y-2">
                  {promosMore.map((p) => (
                    <PromoRow key={p.id} p={p} />
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </section>

      <section className={`${card} space-y-1`}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Notifications</h2>
          <Bell size={18} className="text-brand-green" aria-hidden="true" />
        </div>
        {e.notifications.length === 0 ? (
          <p className="text-sm text-muted">You are all caught up.</p>
        ) : (
          <>
            <ul className="divide-y divide-sage/40">
              {notesShown.map((n, i) => (
                <NoteRow key={i} n={n} />
              ))}
            </ul>
            {notesMore.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-brand-green">
                  Earlier ({notesMore.length})
                </summary>
                <ul className="mt-1 divide-y divide-sage/40">
                  {notesMore.map((n, i) => (
                    <NoteRow key={i} n={n} />
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </section>
    </div>
  );
}
