import { createClient } from "@/lib/supabase/client";
import type { SaleItem } from "@/lib/types";

export type DbCustomer = {
  name: string | null;
  registered: boolean;
  purchases: number;
  backpay_cents: number;
};

export type DbSale = {
  duplicate: boolean;
  merchant_name: string;
  receipt_number: string;
  reference: string;
  purchased_at: string;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  earned_cents: number;
  expires_at: string | null;
  gold_drop_entered: boolean;
  balance_cents: number;
  redeemed_cents: number;
  promotion_name: string | null;
};

export type DbPromo = {
  name: string;
  type: "BackPay Boost" | "Limited-time discount";
  discount_cents: number;
  earned_cents: number;
};

export async function getMyMerchant() {
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Please sign in again.");
  const { data, error } = await supabase
    .from("merchants")
    .select("id, name, backpay_rate_bps, backpay_expiry_days")
    .eq("owner_id", auth.user.id)
    .maybeSingle();
  if (error || !data) throw new Error("No business is linked to this account.");
  return data as {
    id: string;
    name: string;
    backpay_rate_bps: number;
    backpay_expiry_days: number;
  };
}

export async function lookupCustomer(merchantId: string, phone: string) {
  const { data, error } = await createClient().rpc("lookup_customer", {
    p_merchant_id: merchantId,
    p_phone: phone,
  });
  if (error) throw new Error(error.message);
  return data as DbCustomer | null;
}

const toDbItems = (items: SaleItem[]) =>
  items.map((i) => ({
    name: i.name,
    category: i.category,
    qty: i.qty,
    unit_cents: i.unitCents,
    offer_id: i.offerId ?? null,
  }));

export async function previewPromotion(
  merchantId: string,
  phone: string,
  items: SaleItem[],
  discountCents: number
) {
  const { data, error } = await createClient().rpc("promotion_preview", {
    p_merchant_id: merchantId,
    p_phone: phone,
    p_items: toDbItems(items),
    p_discount_cents: discountCents,
  });
  if (error) throw new Error(error.message);
  return data as DbPromo | null;
}

export async function saveSale(sale: {
  merchantId: string;
  phone: string;
  name: string;
  consent: boolean;
  items: SaleItem[];
  discountCents: number;
  method: string;
  ref: string;
  key: string;
}) {
  const { data, error } = await createClient().rpc("record_sale", {
    p_merchant_id: sale.merchantId,
    p_phone: sale.phone,
    p_name: sale.name,
    p_consent: sale.consent,
    p_items: toDbItems(sale.items),
    p_discount_cents: sale.discountCents,
    p_payment_method: sale.method,
    p_external_ref: sale.ref,
    p_idempotency_key: sale.key,
  });
  if (error) throw new Error(error.message);
  return data as DbSale;
}
