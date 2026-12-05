import type { Product } from "@/lib/types";
import { createClient } from "./client";
import { getMyMerchant } from "./sales";

export type DbProduct = Product & { active: boolean };

export async function fetchProducts(): Promise<DbProduct[]> {
  const merchant = await getMyMerchant();
  const { data, error } = await createClient()
    .from("products")
    .select("id, name, category, price_cents, active")
    .eq("merchant_id", merchant.id)
    .order("name");
  if (error) throw new Error(error.message);
  return data.map((p) => ({
    id: p.id as string,
    name: p.name as string,
    category: p.category as string,
    priceCents: p.price_cents as number,
    active: p.active as boolean,
  }));
}

// Pass id = null to add a new product.
export async function saveProduct(
  id: string | null,
  p: { name: string; category: string; priceCents: number; active: boolean }
) {
  const merchant = await getMyMerchant();
  const row = {
    merchant_id: merchant.id,
    name: p.name,
    category: p.category,
    price_cents: p.priceCents,
    active: p.active,
  };
  const table = createClient().from("products");
  const { error } = id
    ? await table.update(row).eq("id", id)
    : await table.insert(row);
  if (error) {
    throw new Error(
      error.code === "23505" ? "You already have a product with that name." : error.message
    );
  }
}
