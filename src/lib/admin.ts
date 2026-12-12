"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Every admin call goes through a database function that checks the caller is an admin.
// The browser never holds a service-role key.
export function useAdminData<T>(fn: string, args: Record<string, unknown> = {}) {
  const key = JSON.stringify(args);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let off = false;
    setLoading(true);
    createClient()
      .rpc(fn, JSON.parse(key))
      .then(({ data: d, error: e }) => {
        if (off) return;
        if (e) setError(e.message);
        else {
          setData(d as T);
          setError("");
        }
        setLoading(false);
      });
    return () => {
      off = true;
    };
  }, [fn, key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

// Runs an admin action. Returns an error message, or null when it worked.
export async function adminAction(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const { error } = await createClient().rpc(fn, args);
  return error ? error.message : null;
}

export const dollars = (cents: number | null | undefined) =>
  cents == null ? "-" : "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        timeZone: "Africa/Harare",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";

export const dayOnly = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Harare", day: "2-digit", month: "short", year: "numeric" })
    : "-";
