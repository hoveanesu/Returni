import type { GoldEntry } from "@/lib/golddrop";
import { createClient } from "./client";
import { getMyMerchant } from "./sales";

export async function fetchGoldEntries(): Promise<GoldEntry[]> {
  const merchant = await getMyMerchant();
  const { data, error } = await createClient().rpc("gold_drop_data", {
    p_merchant_id: merchant.id,
  });
  if (error) throw new Error(error.message);
  return (data as (Omit<GoldEntry, "entryNo"> & { id: string })[]).map((e) => ({
    ...e,
    entryNo: `GD-${e.receiptNo.replace(/\D/g, "").padStart(8, "0")}`,
    // Same text format as nextDraw(), so entries match the current draw
    drawAt: new Date(e.drawAt).toISOString(),
  }));
}
