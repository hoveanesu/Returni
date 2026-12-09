import { createClient } from "@/lib/supabase/client";
import type { Transaction } from "@/lib/types";
export type QueueResult =
  | { ok: true; messageId: string; status: string; created: boolean }
  | { ok: false; error: string };
// Called AFTER the sale is saved. A failure here never undoes the sale.
// The database builds the receipt from the saved sale and checks consent.
export async function queueReceipt(
  tx: Transaction,
  // Kept so existing callers still compile. Consent is read from the database.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _consent?: boolean
): Promise<QueueResult> {
  try {
    const { data, error } = await createClient().rpc("queue_receipt_message", {
      p_idempotency_key: tx.key,
    });
    if (error || !data) {
      return { ok: false, error: error?.message ?? "Could not queue the receipt." };
    }
    const r = data as { id: string; status: string; created: boolean };
    return { ok: true, messageId: r.id, status: r.status, created: !!r.created };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}