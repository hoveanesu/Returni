"use client";

import { useCallback, useEffect, useState } from "react";
import type { Store } from "@/lib/engine";
import type { Customer, Transaction } from "@/lib/types";
import { createClient } from "./client";
import { getMyMerchant } from "./sales";

export type DbCustomerRow = Customer & {
  firstSeenAt: string;
  lastSeenAt: string;
  earnedCents: number;
  redeemedCents: number;
  goldDropEntries: number;
  returniPricesUsed: number;
};

export type MerchantData = {
  merchantName: string;
  transactions: Transaction[];
  customers: DbCustomerRow[];
  redemptions: { createdAt: string; costCents: number }[];
};

async function fetchMerchantData(): Promise<MerchantData> {
  const merchant = await getMyMerchant();
  const { data, error } = await createClient().rpc("merchant_data", {
    p_merchant_id: merchant.id,
  });
  if (error) throw new Error(error.message);
  return data as MerchantData;
}

// Same shape as the old demo store, so existing calculations keep working.
export const toStore = (d: MerchantData): Store => ({
  customers: d.customers,
  transactions: d.transactions,
  redemptions: d.redemptions.map((r, i) => ({
    ref: String(i),
    key: String(i),
    phone: "",
    offerId: "",
    offerName: "",
    returniCents: 0,
    ...r,
  })),
  ledger: [],
});

export function useMerchantData() {
  const [data, setData] = useState<MerchantData | null>(null);
  const [error, setError] = useState("");

  const reload = useCallback(() => {
    fetchMerchantData()
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, reload };
}
