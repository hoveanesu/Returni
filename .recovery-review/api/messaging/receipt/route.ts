import { after, NextResponse } from "next/server";
import { guardSending, loadService } from "@/lib/messaging/runtime";
import type { OutboundMessage, ReceiptEvent } from "@/lib/messaging/types";
import { maskPhone } from "@/lib/messaging/util";
import { createClient } from "@/lib/supabase/server";
function dto(m: OutboundMessage) {
  return {
    id: m.id,
    // For receipts, params[3] is the receipt number (see templates.ts)
    label: m.category === "receipt" ? `Receipt ${m.params[3] ?? ""}`.trim() : "Promotion",
    status: m.status,
    attempts: m.attempts,
    createdAt: m.createdAt,
    phone: maskPhone(m.customerPhone),
    failureCode: m.failureCode,
    failureReason: m.failureReason,
    simulated: m.simulated,
    resendOf: m.resendOf,
    body: m.bodyPreview,
  };
}
type SaleData = {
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
  whatsappConsent: boolean;
  receiptsEnabled: boolean;
};
const fail = (error: string, status: number) =>
  NextResponse.json({ ok: false, error }, { status });
// Who is calling? A signed-in owner of an ACTIVE business, or nobody.
async function currentMerchant() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase
    .from("merchants")
    .select("id, status")
    .eq("owner_id", auth.user.id)
    .maybeSingle();
  if (!data || data.status !== "active") return null;
  return { supabase, merchantId: data.id as string, userId: auth.user.id };
}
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
export async function POST(req: Request) {
  const blocked = guardSending(req);
  if (blocked) return blocked;
  const me = await currentMerchant();
  if (!me) return fail("Sign in as an active business to use messaging.", 401);
  const loaded = loadService();
  if (loaded.error) return loaded.error;
  const svc = loaded.svc;
  let body: { action?: unknown; messageId?: unknown; saleKey?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Invalid request.", 400);
  }
  const id = typeof body.messageId === "string" ? body.messageId : "";
  switch (body.action) {
    case "queue_receipt": {
      const saleKey = typeof body.saleKey === "string" ? body.saleKey.trim() : "";
      if (!saleKey) return fail("Missing sale reference.", 400);
      // The saved sale is read from the database under this merchant's session.
      const { data, error } = await me.supabase.rpc("receipt_message_data", {
        p_merchant_id: me.merchantId,
        p_idempotency_key: saleKey,
      });
      if (error || !data) return fail(error?.message ?? "Sale not found.", 404);
      const sale = data as SaleData;
      if (!sale.receiptsEnabled) {
        return fail("WhatsApp receipts are switched off in Settings.", 409);
      }
      // The database is the source of truth for consent (including STOP).
      const now = Date.now();
      if (sale.whatsappConsent) {
        svc.consent.grant(
          sale.phone,
          "transactional",
          "database_consent",
          "Customer agreed to WhatsApp receipts (saved at point of sale)",
          now
        );
      } else {
        svc.consent.withdraw(sale.phone, "transactional", "database_no_consent", now);
      }
      const event: ReceiptEvent = {
        kind: "receipt",
        transactionId: sale.receiptId,
        merchantId: me.merchantId,
        merchantName: sale.merchantName,
        branch: sale.branch,
        customerPhone: sale.phone,
        customerName: sale.customerName ?? undefined,
        receiptNo: sale.receiptNo,
        dateText: dateText(sale.purchasedAt),
        items: sale.items,
        totalCents: Number(sale.totalCents),
        backpayEarnedCents: Number(sale.earnedCents),
        goldDrop: sale.goldDrop,
      };
      const r = svc.enqueue(event);
      if (!r.ok) return fail(r.detail, 422);
      if (r.created && r.message.status === "queued") {
        after(async () => {
          await svc.processQueue();
        });
      }
      return NextResponse.json({
        ok: true,
        messageId: r.message.id,
        status: r.message.status,
        created: r.created,
      });
    }
    case "list":
      return NextResponse.json({
        ok: true,
        provider: { name: svc.provider.name, simulated: svc.provider.simulated },
        senderId: svc.senderId,
        messages: svc.listForMerchant(me.merchantId).map(dto),
      });
    case "status": {
      const m = svc.getForMerchant(me.merchantId, id);
      if (!m) return fail("Message not found.", 404);
      return NextResponse.json({ ok: true, message: dto(m) });
    }
    case "process": {
      const summary = await svc.processQueue();
      return NextResponse.json({ ok: true, summary });
    }
    case "resend": {
      const r = svc.resend(me.merchantId, id, me.userId);
      if (!r.ok) return fail(r.detail, 409);
      after(async () => {
        await svc.processQueue();
      });
      return NextResponse.json({ ok: true, messageId: r.message.id });
    }
    default:
      return fail("Unknown action.", 400);
  }
}