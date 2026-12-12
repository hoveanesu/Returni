"use client";

import { useEffect, useState } from "react";
import { getMyMerchant } from "@/lib/supabase/sales";
import { createClient } from "@/lib/supabase/client";
import { usd } from "@/lib/format";
import { btnPrimary, cardCls, inputCls } from "@/lib/ui";

type Found = {
  code: string;
  state: "valid" | "redeemed" | "expired" | "cancelled" | "not_claimed";
  prize: string;
  valueCents: number | null;
  customer: string;
};

const WHY: Record<Found["state"], string> = {
  valid: "",
  redeemed: "This voucher was already redeemed.",
  expired: "This voucher has expired.",
  cancelled: "This voucher has been cancelled.",
  not_claimed: "The winner has not claimed this voucher yet. Ask them to claim it in the RETURNi app.",
};

export default function VouchersPage() {
  const [merchantId, setMerchantId] = useState("");
  const [code, setCode] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    getMyMerchant()
      .then((m) => setMerchantId(m.id))
      .catch((e: Error) => setError(e.message));
  }, []);

  async function lookup() {
    if (!merchantId || busy) return;
    setBusy(true);
    setError("");
    setDone("");
    setFound(null);
    const { data, error: e } = await createClient().rpc("merchant_lookup_voucher", {
      p_merchant_id: merchantId,
      p_code: code,
    });
    setBusy(false);
    if (e) return setError(e.message);
    setFound(data as Found);
  }

  async function redeem() {
    if (!found || busy) return;
    if (!window.confirm("Redeem this voucher now? It can only be used once.")) return;
    setBusy(true);
    setError("");
    const { error: e } = await createClient().rpc("merchant_redeem_voucher", {
      p_merchant_id: merchantId,
      p_code: found.code,
    });
    setBusy(false);
    if (e) return setError(e.message);
    setDone("Voucher redeemed. Give the customer their prize: " + found.prize + ".");
    setFound(null);
    setCode("");
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Gold Drop vouchers</h1>
        <p className="text-sm text-muted">
          A customer who won Gold Drop shows you a code like GD-ABC123. Check it here, then redeem it and give them
          their prize.
        </p>
      </div>
      <div className={cardCls + " space-y-3"}>
        <input
          className={inputCls}
          placeholder="Voucher code, e.g. GD-ABC123"
          value={code}
          maxLength={12}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          aria-label="Voucher code"
        />
        <button type="button" className={btnPrimary} disabled={busy || code.trim().length < 4} onClick={lookup}>
          {busy ? "Checking..." : "Check voucher"}
        </button>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm font-semibold text-brand-green">
            {done}
          </p>
        )}
      </div>

      {found && (
        <div className={cardCls + " space-y-2"}>
          <p className="text-xs text-muted">Voucher {found.code}</p>
          <p className="text-lg font-bold">{found.prize}</p>
          {found.valueCents !== null && <p className="text-sm">Value: {usd(Number(found.valueCents))}</p>}
          <p className="text-sm text-muted">Winner: {found.customer}</p>
          {found.state === "valid" ? (
            <button type="button" className={btnPrimary} disabled={busy} onClick={redeem}>
              {busy ? "Redeeming..." : "Redeem voucher"}
            </button>
          ) : (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{WHY[found.state]}</p>
          )}
        </div>
      )}
    </div>
  );
}
