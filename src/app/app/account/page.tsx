import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { usd } from "@/lib/format";
import { card } from "@/lib/ui";
import {
  InAppPreferences,
  LogoutButton,
  NameForm,
  PasswordForm,
  PreferencesForm,
} from "@/components/customer/AccountControls";
import type { AccountData } from "@/lib/account";
import type { NotifPrefs } from "@/lib/notifications";
import {
  dateTime,
  initials,
  longDate,
  monthYear,
  shortDate,
  signedUsd,
  type BackPayData,
  type Purchase,
} from "@/lib/customer";

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-base font-semibold">{children}</h2>;
}

function ViewAll({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="flex items-center text-sm font-medium text-brand-green">
      {label} <ChevronRight size={16} aria-hidden="true" />
    </Link>
  );
}

export default async function AccountPage() {
  const supabase = await createClient();

  const { data: auth } = await supabase.auth.getUser();
  const hasPassword = auth.user?.app_metadata?.has_password === true;

  const { data: accountData, error } = await supabase.rpc("customer_account");
  if (error) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        We could not load your account. Please try again.
      </p>
    );
  }
  const a = accountData as AccountData | null;
  if (!a) redirect("/join");

  const [purchasesRes, backpayRes, notifRes] = await Promise.all([
    supabase.rpc("customer_purchases", { p_limit: 3 }),
    supabase.rpc("customer_backpay"),
    supabase.rpc("my_notifications"),
  ]);
  const inAppPrefs = (notifRes.data as { prefs?: NotifPrefs } | null)?.prefs ?? null;
  const purchases = (purchasesRes.data as Purchase[] | null) ?? [];
  const backpay = (backpayRes.data as BackPayData | null) ?? null;
  const history = backpay?.history.slice(0, 3) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/app" aria-label="Back" className="text-muted">
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
        <h1 className="text-xl font-bold">My Account</h1>
      </div>

      {/* Personal information */}
      <section className={`${card} space-y-4`}>
        <SectionTitle>Personal information</SectionTitle>
        <div className="flex items-center gap-3">
          <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-green text-lg font-bold text-white">
            {initials(a.name)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{a.name || "RETURNi member"}</p>
            <p className="text-xs text-muted">Member since {monthYear(a.memberSince)}</p>
          </div>
        </div>
        <NameForm initialName={a.name ?? ""} />
      </section>

      {/* Linked WhatsApp number */}
      <section className={`${card} space-y-2`}>
        <SectionTitle>Linked WhatsApp number</SectionTitle>
        <p className="text-lg font-bold">{a.phone}</p>
        <p className="text-xs text-muted">
          Your number is your RETURNi account. Your purchases, BackPay and Gold Drop entries are
          linked to it. To change your number, contact RETURNi support.
        </p>
        <p className="text-xs">
          Receipts on WhatsApp:{" "}
          <span className={a.whatsappOptIn ? "font-semibold text-brand-green" : "font-semibold"}>
            {a.whatsappOptIn ? "On" : "Off"}
          </span>
        </p>
      </section>

      {/* Purchase history */}
      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between">
          <SectionTitle>Purchase history</SectionTitle>
          <ViewAll href="/app/purchases" label="View all" />
        </div>
        {purchases.length === 0 ? (
          <p className="text-sm text-muted">Your purchases will appear here.</p>
        ) : (
          purchases.map((p) => (
            <div key={p.receiptNo + p.at} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{p.merchantName}</p>
                <p className="text-xs text-muted">
                  {p.receiptNo} - {dateTime(p.at)}
                </p>
              </div>
              <p className="shrink-0 text-sm font-semibold">{usd(Number(p.totalCents))}</p>
            </div>
          ))
        )}
      </section>

      {/* BackPay history */}
      <section className={`${card} space-y-3`}>
        <div className="flex items-center justify-between">
          <SectionTitle>BackPay history</SectionTitle>
          <ViewAll href="/app/backpay" label="View all" />
        </div>
        {history.length === 0 ? (
          <p className="text-sm text-muted">No BackPay activity yet.</p>
        ) : (
          history.map((h, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {h.kind === "earn"
                    ? "BackPay earned"
                    : h.kind === "redeem"
                      ? "BackPay used"
                      : "BackPay update"}{" "}
                  - {h.merchantName}
                </p>
                <p className="text-xs text-muted">{shortDate(h.at)}</p>
              </div>
              <p
                className={
                  "shrink-0 text-sm font-semibold " +
                  (Number(h.amountCents) > 0 ? "text-brand-green" : "")
                }
              >
                {signedUsd(Number(h.amountCents))}
              </p>
            </div>
          ))
        )}
      </section>

      {/* Gold Drop history */}
      <section className={`${card} space-y-3`}>
        <SectionTitle>Gold Drop history</SectionTitle>
        {a.goldHistory.length === 0 ? (
          <p className="text-sm text-muted">Your Gold Drop entries will appear here.</p>
        ) : (
          a.goldHistory.map((g, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  Entry - {g.merchantName} ({g.receiptNo})
                </p>
                <p className="text-xs text-muted">
                  {shortDate(g.at)}
                  {g.drawAt ? " - draw " + longDate(g.drawAt) : ""}
                </p>
              </div>
              <span
                className={
                  "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold " +
                  (g.inDraw ? "bg-green-50 text-brand-green" : "bg-surface-alt text-muted")
                }
              >
                {g.inDraw ? "In draw" : "Past draw"}
              </span>
            </div>
          ))
        )}
      </section>

      {/* Notification preferences */}
      <section className={`${card} space-y-4`}>
        <SectionTitle>Notification preferences</SectionTitle>
        {inAppPrefs && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">In the app</p>
            <InAppPreferences initial={inAppPrefs} />
          </div>
        )}
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">On WhatsApp</p>
          <PreferencesForm whatsapp={a.whatsappOptIn} marketing={a.marketingOptIn} />
          <p className="mt-1 text-xs text-muted">
            You can also reply STOP to any RETURNi WhatsApp message.
          </p>
        </div>
      </section>

      {/* Privacy and security */}
      <section className={`${card} space-y-4`}>
        <SectionTitle>Privacy and security</SectionTitle>
        <PasswordForm hasPassword={hasPassword} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/privacy" className="font-medium text-brand-green underline">
            Privacy policy
          </Link>
          <Link href="/terms" className="font-medium text-brand-green underline">
            Terms of use
          </Link>
        </div>
      </section>

      {/* Help and support */}
      <section className={`${card} space-y-2`}>
        <SectionTitle>Help and support</SectionTitle>
        <p className="text-sm text-muted">
          Questions about a purchase, your BackPay or your account? Our team is happy to help.
        </p>
        <Link href="/contact" className="text-sm font-medium text-brand-green underline">
          Contact RETURNi
        </Link>
      </section>

      {/* Logout */}
      <LogoutButton />
    </div>
  );
}
