"use client";

import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { usd } from "@/lib/format";
import { statusOf } from "@/lib/prices-demo";
import { fetchOffers, type DbOffer } from "@/lib/supabase/offers";
import { btnPrimary } from "@/lib/ui";

type Shopper = {
  name: string;
  registered: boolean;
  purchases: number;
  backpayCents: number;
};

// Choosing a price only adds it to the sale. BackPay is taken when the sale is completed.
export function RedeemModal({
  customer,
  usedCents,
  usedOfferIds,
  onClose,
  onPick,
}: {
  customer: Shopper | null;
  usedCents: number; // BackPay already committed to this sale
  usedOfferIds: string[];
  onClose: () => void;
  onPick: (offer: DbOffer) => void;
}) {
  const [offers, setOffers] = useState<DbOffer[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchOffers()
      .then(setOffers)
      .catch((e: Error) => setError(e.message));
  }, []);

  const available = (customer?.backpayCents ?? 0) - usedCents;
  const active = (offers ?? []).filter((o) => statusOf(o) === "Active");

  function reason(o: DbOffer) {
    if (!customer) return "";
    if (o.eligibility === "Registered customers only" && !customer.registered)
      return "Registered customers only";
    if (o.eligibility === "Frequent customers (10+ purchases)" && customer.purchases < 10)
      return "Needs 10 or more purchases";
    const inSale = usedOfferIds.filter((id) => id === o.id).length;
    if (o.limit !== null && o.redeemed + inSale >= o.limit) return "Limit reached";
    if (available < o.backpayCents) return "Not enough BackPay";
    return "";
  }

  return (
    <Modal title="Redeem BackPay" onClose={onClose} wide>
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {!customer ? (
        <p className="text-sm">
          Enter the number of a customer who has bought from you before, then try again.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl bg-surface-alt p-3">
            <p className="font-semibold">{customer.name}</p>
            <p className="text-xs text-muted">
              {customer.registered ? "Registered" : "Not registered"}
            </p>
            <p className="mt-2 text-sm">
              Available BackPay:{" "}
              <span className="text-lg font-bold text-brand-green">{usd(available)}</span>
            </p>
          </div>

          <p className="text-sm font-medium">Available RETURNi Prices</p>
          {!offers && !error && <p className="text-sm text-muted">Loading offers...</p>}
          {offers && active.length === 0 && (
            <p className="text-sm text-muted">
              No active offers. Create one on the RETURNi Prices tab.
            </p>
          )}
          <ul className="space-y-2">
            {active.map((o) => {
              const why = reason(o);
              return (
                <li
                  key={o.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-sage/60 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{o.product}</p>
                    <p className="text-xs text-muted">
                      <span className="line-through">{usd(o.standardCents)}</span>{" "}
                      <span className="font-semibold text-brand-green">{usd(o.returniCents)}</span>{" "}
                      · uses {usd(o.backpayCents)} BackPay
                    </p>
                    {why && <p className="mt-0.5 text-xs text-red-600">{why}</p>}
                  </div>
                  <button className={btnPrimary} disabled={!!why} onClick={() => onPick(o)}>
                    Select
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted">
            Confirm with the customer first. BackPay is taken only when the sale is completed.
          </p>
        </div>
      )}
    </Modal>
  );
}
