import type { Offer, RedemptionRow } from "@/lib/prices-demo";
import { createClient } from "./client";
import { getMyMerchant } from "./sales";

export type DbOffer = Offer & { history: RedemptionRow[] };

export async function fetchOffers() {
  const merchant = await getMyMerchant();
  const { data, error } = await createClient().rpc("merchant_offers", {
    p_merchant_id: merchant.id,
  });
  if (error) throw new Error(error.message);
  return data as DbOffer[];
}

// Pass id = null to create a new offer.
export async function saveOffer(id: string | null, offer: Offer) {
  const merchant = await getMyMerchant();
  const { error } = await createClient().rpc("save_offer", {
    p_merchant_id: merchant.id,
    p_offer_id: id,
    p_offer: offer,
  });
  if (error) throw new Error(error.message);
}

export async function saveBackpaySettings(ratePct: number, expiryDays: number) {
  const merchant = await getMyMerchant();
  const { error } = await createClient().rpc("update_backpay_settings", {
    p_merchant_id: merchant.id,
    p_rate_bps: Math.round(ratePct * 100),
    p_expiry_days: expiryDays,
  });
  if (error) throw new Error(error.message);
}
