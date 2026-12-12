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

// Shared in-memory cache for this browser tab. Screens show the last result
// straight away, then always re-fetch in the background, so numbers stay
// correct but switching tabs no longer waits on the full history each time.
// It is cleared on sign-in/sign-out so one merchant never sees another's data.
let cached: MerchantData | null = null;
let inFlight: Promise<MerchantData> | null = null;
let watching = false;

function watchAuth() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  createClient().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") {
      cached = null;
      inFlight = null;
    }
  });
}

function loadShared(): Promise<MerchantData> {
  if (!inFlight) {
    const p = fetchMerchantData()
      .then((d) => {
        if (inFlight === p) cached = d;
        return d;
      })
      .finally(() => {
        if (inFlight === p) inFlight = null;
      });
    inFlight = p;
  }
  return inFlight;
}

export function useMerchantData() {
  const [data, setData] = useState<MerchantData | null>(cached);
  const [error, setError] = useState("");

  const reload = useCallback(() => {
    // A reload after a change (new sale, redemption) must not reuse a request
    // that started before the change.
    inFlight = null;
    loadShared()
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    watchAuth();
    loadShared()
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  return { data, error, reload };
}
