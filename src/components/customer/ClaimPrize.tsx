"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Crown } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { usd } from "@/lib/format";
import { longDate } from "@/lib/customer";
import ShareWin from "@/components/customer/ShareWin";

export type MyWin = {
  id: string;
  prize: string;
  prizeValueCents: number | null;
  status: "selected" | "notified" | "claimed" | "paid";
  code: string;
  deadline: string | null;
  expired: boolean;
  method: string | null;
  wonAt: string;
  voucherExpiresAt: string | null;
  voucherExpired: boolean;
  redeemedAt: string | null;
  redeemedMerchant: string | null;
};

function daysLeft(iso: string | null): number | null {
  if (!iso) return null;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));
}

export default function ClaimPrize({ win, inviteCode }: { win: MyWin; inviteCode: string | null }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const open = (win.status === "selected" || win.status === "notified") && !win.expired;
  const left = daysLeft(win.deadline);

  async function claim() {
    setBusy(true);
    setError("");
    const { error: e } = await createClient().rpc("customer_claim_prize", {
      p_winner: win.id,
    });
    setBusy(false);
    if (e) return setError(e.message);
    router.refresh();
  }

  const value = win.prizeValueCents !== null ? " (" + usd(Number(win.prizeValueCents)) + ")" : "";

  return (
    <section className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold text-brand-navy">
        <Crown size={20} className="text-amber-500" aria-hidden="true" />
        You won Gold Drop!
      </h2>
      <p className="text-sm">
        <b>{win.prize}</b>
        {value} - drawn {longDate(win.wonAt)}
      </p>

      {open && (
        <div className="space-y-3 rounded-xl bg-white p-4">
          <p className="text-sm font-semibold">Claim your Gold Drop voucher</p>
          <p className="text-xs text-muted">
            Tap Claim to activate your voucher. You can spend it at any participating RETURNi store, so your win stays
            inside RETURNi.
            {left !== null && " Claim within " + left + (left === 1 ? " day." : " days.")}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={claim}
            className="w-full rounded-xl bg-brand-green px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Claiming..." : "Claim my voucher"}
          </button>
          {error && (
            <p role="alert" className="text-xs text-red-700">
              {error}
            </p>
          )}
        </div>
      )}

      {win.expired && (
        <p className="rounded-xl bg-white p-3 text-sm text-red-700">
          The claim window closed on {win.deadline ? longDate(win.deadline) : "the deadline"}. Please contact RETURNi
          support through your WhatsApp receipt chat.
        </p>
      )}

      {win.status === "claimed" && (
        <div className="space-y-1 rounded-xl bg-white p-4 text-center">
          <p className="text-xs text-muted">Your voucher code</p>
          <p className="text-3xl font-bold tracking-widest text-brand-navy">{win.code}</p>
          {win.voucherExpired ? (
            <p className="text-xs text-red-700">This voucher has expired. Please contact RETURNi support.</p>
          ) : (
            <p className="text-xs text-muted">
              Show this code at any participating RETURNi store to use your prize.
              {win.voucherExpiresAt && " Valid until " + longDate(win.voucherExpiresAt) + "."}
            </p>
          )}
        </div>
      )}
      {win.status === "paid" && (
        <p className="rounded-xl bg-white p-3 text-sm font-semibold text-brand-green">
          Voucher redeemed{win.redeemedMerchant ? " at " + win.redeemedMerchant : ""}
          {win.redeemedAt ? " on " + longDate(win.redeemedAt) : ""}. Enjoy! Code {win.code}.
        </p>
      )}

      <div className="space-y-2 rounded-xl bg-brand-navy p-4 text-white">
        <p className="text-sm font-semibold">Show your friends you won</p>
        <p className="text-xs text-white/80">
          Share your win on WhatsApp, Instagram or TikTok. Each share can earn you a free Gold Drop entry (up to 3 a week).
        </p>
        <ShareWin
          winnerId={win.id}
          prize={win.prize}
          inviteCode={inviteCode}
          headline="I WON!"
          message={
            "I just won " + win.prize + " in the RETURNi Gold Drop! Every purchase is a chance to win. Join so you don't miss the next one."
          }
        />
      </div>
    </section>
  );
}
