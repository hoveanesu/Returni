import type { Promotion } from "@/lib/promos-demo";
import { createClient } from "./client";
import { getMyMerchant } from "./sales";

export async function fetchPromotions(): Promise<Promotion[]> {
  const merchant = await getMyMerchant();
  const { data, error } = await createClient()
    .from("promotions")
    .select("*, promotion_uses(customer_id, cost_cents, sale_total_cents)")
    .eq("merchant_id", merchant.id)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data.map((r) => {
    const uses: { customer_id: string; cost_cents: number; sale_total_cents: number }[] =
      r.promotion_uses ?? [];
    return {
    id: r.id,
    name: r.name,
    description: r.description,
    type: r.promo_type,
    boostPct: r.boost_pct,
    discountPct: r.discount_pct,
    products: r.products,
    audience: r.audience,
    start: r.start_date ?? "",
    end: r.end_date ?? "",
    budgetCents: r.budget_cents,
    message: r.message,
    draft: r.draft,
    paused: r.paused,
    spentCents: uses.reduce((n, u) => n + u.cost_cents, 0),
    // Message results stay at zero until sending is connected
    reached: 0,
    delivered: 0,
    engaged: 0,
    redemptions: uses.length,
    repeatPurchases: uses.length - new Set(uses.map((u) => u.customer_id)).size,
    salesCents: uses.reduce((n, u) => n + u.sale_total_cents, 0),
    };
  });
}

// Pass id = null to create a new campaign.
export async function savePromotion(id: string | null, p: Promotion) {
  const merchant = await getMyMerchant();
  const row = {
    merchant_id: merchant.id,
    name: p.name,
    description: p.description,
    promo_type: p.type,
    boost_pct: p.boostPct,
    discount_pct: p.discountPct,
    products: p.products,
    audience: p.audience,
    start_date: p.start || null,
    end_date: p.end || null,
    budget_cents: p.budgetCents,
    message: p.message,
    draft: p.draft,
    paused: p.paused,
  };
  const table = createClient().from("promotions");
  const { error } = id
    ? await table.update(row).eq("id", id)
    : await table.insert(row);
  if (error) throw new Error(error.message);
}
