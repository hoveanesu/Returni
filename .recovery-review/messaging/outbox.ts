import { renderReceipt } from "./templates";
import type { ReceiptEvent } from "./types";

export type OutboxPayload = {
  merchantName: string;
  branch: string;
  receiptId: string;
  receiptNo: string;
  purchasedAt: string;
  phone: string;
  customerName: string | null;
  items: { name: string; qty: number; unitCents: number }[];
  totalCents: number;
  earnedCents: number;
  goldDrop: "active" | "pending" | "none";
};

export type OutboxRow = {
  id: string;
  customer_id?: string;
  status: "pending" | "sent" | "skipped";
  skip_reason: string | null;
  phone: string;
  payload: OutboxPayload;
  created_at: string;
  sent_at: string | null;
};

export const LINK_PLACEHOLDER = "(your personal link is added when you press Send)";

function dateText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-GB", {
    timeZone: "Africa/Harare",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// The receipt text, same wording as the WhatsApp template.
// `link` is the customer's personal RETURNi link. Merchants never see it.
export function receiptText(p: OutboxPayload, link?: string | null): string {
  const event: ReceiptEvent = {
    kind: "receipt",
    transactionId: p.receiptId,
    merchantId: "",
    merchantName: p.merchantName,
    branch: p.branch,
    customerPhone: p.phone,
    customerName: p.customerName ?? undefined,
    receiptNo: p.receiptNo,
    dateText: dateText(p.purchasedAt),
    items: p.items,
    totalCents: Number(p.totalCents),
    backpayEarnedCents: Number(p.earnedCents),
    goldDrop: p.goldDrop,
  };
  const body = renderReceipt(event).body;
  if (!link) return body;
  return (
    body +
    "\n\nSee your BackPay and Gold Drop on RETURNi: " +
    link +
    "\nThis link is personal to you. Please do not share it."
  );
}

// Opens WhatsApp (app or WhatsApp Web) with the message typed in.
export function whatsappLink(phone: string, text: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return "https://api.whatsapp.com/send?phone=" + digits + "&text=" + encodeURIComponent(text);
}