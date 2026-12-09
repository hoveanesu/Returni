"use client";
import type { QueueResult } from "@/lib/messaging/client";
export function ReceiptMessageStatus({ result }: { result: QueueResult | null }) {
  let tone = "wait";
  let text = "Queuing the WhatsApp receipt...";
  if (result && !result.ok) {
    tone = "bad";
    text = "WhatsApp receipt not queued: " + result.error;
  } else if (result && result.ok) {
    if (result.status === "skipped") {
      tone = "bad";
      text =
        "WhatsApp receipt not sent: no WhatsApp consent on record, or receipts are switched off in Settings.";
    } else if (result.status === "sent") {
      tone = "ok";
      text = "WhatsApp receipt already sent by RETURNi.";
    } else {
      tone = "ok";
      text = "WhatsApp receipt queued. RETURNi will send it shortly. See Messages for status.";
    }
  }
  const cls =
    tone === "ok"
      ? "bg-green-50 text-green-800"
      : tone === "bad"
        ? "bg-amber-50 text-amber-800"
        : "bg-surface-alt text-brand-blue";
  return (
    <p role="status" className={"mb-3 rounded-lg px-3 py-2 text-sm " + cls}>
      Sale saved. {text}
    </p>
  );
}