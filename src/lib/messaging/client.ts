import type { Transaction } from "@/lib/types";
export type QueueResult =
  | { ok: true; messageId: string; status: string; created: boolean }
  | { ok: false; error: string };
// Called AFTER the sale is saved. A failure here never undoes the sale.
// Only the sale key is sent: the server reads the saved sale from the
// database, so amounts and consent cannot be changed from the browser.
export async function queueReceipt(
  tx: Transaction,
  // Kept so existing callers still compile. Consent is read from the database.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _consent?: boolean
): Promise<QueueResult> {
  try {
    const res = await fetch("/api/messaging/receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "queue_receipt", saleKey: tx.key }),
    });
    const j = (await res.json()) as {
      ok?: boolean;
      error?: string;
      messageId?: string;
      status?: string;
      created?: boolean;
    };
    if (res.ok && j.ok && j.messageId) {
      return { ok: true, messageId: j.messageId, status: j.status ?? "queued", created: !!j.created };
    }
    return { ok: false, error: j.error ?? "The messaging service refused the request." };
  } catch {
    return { ok: false, error: "Could not reach the messaging service." };
  }
}