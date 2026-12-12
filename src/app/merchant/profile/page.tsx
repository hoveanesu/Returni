"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { fmtDate, usd } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import { createClient } from "@/lib/supabase/client";
import { useMerchantData } from "@/lib/supabase/merchant-data";
import { getMyMerchant } from "@/lib/supabase/sales";
import {
  DOC_TYPES,
  SUPPORT_CATEGORIES,
  changePassword,
  documentLink,
  fetchProfileData,
  submitSupport,
  updateOwner,
  uploadDocument,
  validateDocument,
  type DocType,
  type ProfileData,
} from "@/lib/supabase/profile";
import { btnGhost, btnPrimary, cardCls, inputCls } from "@/lib/ui";

const SECTIONS = [
  ["business", "Business"],
  ["account", "Account & Security"],
  ["returni", "RETURNi Settings"],
  ["billing", "Billing"],
  ["performance", "Performance"],
  ["verification", "Verification"],
  ["notifications", "Notifications"],
  ["help", "Help & Support"],
] as const;

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section id={id} className={`${cardCls} scroll-mt-20`}>
      <h2 className="text-base font-semibold">{title}</h2>
      {note && <p className="mb-3 text-xs text-muted">{note}</p>}
      {!note && <div className="mb-3" />}
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-sage/40 py-2 first:border-t-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-right text-sm font-medium">{value || <span className="text-muted">Not set</span>}</dd>
    </div>
  );
}

function OnOff({ on }: { on: boolean }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${on ? "bg-green-100 text-green-800" : "bg-surface-alt text-muted"}`}>
      {on ? "On" : "Off"}
    </span>
  );
}

function Msg({ ok, text }: { ok: boolean; text: string }) {
  if (!text) return null;
  return (
    <p role={ok ? "status" : "alert"} className={`mt-3 rounded-xl px-3 py-2 text-sm ${ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
      {text}
    </p>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="mb-3">
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      {children}
    </div>
  );
}

function OwnerOnly() {
  return <p className="rounded-xl bg-surface-alt px-3 py-2 text-xs text-muted">Only the account owner can change this.</p>;
}

/* ---------------- Account owner ---------------- */
function OwnerCard({ pd, canEdit, onSaved }: { pd: ProfileData; canEdit: boolean; onSaved: () => void }) {
  const [name, setName] = useState(pd.owner.fullName ?? "");
  const [phone, setPhone] = useState(pd.owner.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: true, text: "" });
  async function save() {
    setBusy(true);
    setMsg({ ok: true, text: "" });
    try {
      await updateOwner(name, phone);
      setMsg({ ok: true, text: "Owner details saved." });
      onSaved();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Account owner</h3>
      <Field label="Full name" id="own-name">
        <input id="own-name" className={inputCls} value={name} disabled={!canEdit} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Mobile number (also your WhatsApp contact for RETURNi)" id="own-phone">
        <input id="own-phone" className={inputCls} value={phone} disabled={!canEdit} inputMode="tel" autoComplete="tel" placeholder="0771234567" onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <Field label="Login email" id="own-email">
        <input id="own-email" className={inputCls} value={pd.owner.email ?? ""} disabled readOnly />
      </Field>
      {canEdit ? (
        <button type="button" className={btnPrimary} onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save owner details"}
        </button>
      ) : (
        <OwnerOnly />
      )}
      <Msg {...msg} />
    </div>
  );
}

function PasswordCard({ email, canEdit }: { email: string; canEdit: boolean }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [conf, setConf] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: true, text: "" });
  async function save() {
    setBusy(true);
    setMsg({ ok: true, text: "" });
    try {
      await changePassword(email, cur, next, conf);
      setCur("");
      setNext("");
      setConf("");
      setMsg({ ok: true, text: "Password changed." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }
  return (
    <div className="mt-6 border-t border-sage/40 pt-4">
      <h3 className="mb-2 text-sm font-semibold">Change password</h3>
      {!canEdit ? (
        <OwnerOnly />
      ) : (
        <>
          <Field label="Current password" id="pw-cur">
            <input id="pw-cur" type="password" className={inputCls} value={cur} autoComplete="current-password" onChange={(e) => setCur(e.target.value)} />
          </Field>
          <Field label="New password (8+ characters, letters and numbers)" id="pw-new">
            <input id="pw-new" type="password" className={inputCls} value={next} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Repeat new password" id="pw-conf">
            <input id="pw-conf" type="password" className={inputCls} value={conf} autoComplete="new-password" onChange={(e) => setConf(e.target.value)} />
          </Field>
          <button type="button" className={btnPrimary} onClick={save} disabled={busy || !email}>
            {busy ? "Changing…" : "Change password"}
          </button>
          <Msg {...msg} />
        </>
      )}
    </div>
  );
}

/* ---------------- Verification documents ---------------- */
function DocumentsCard({ merchantId, pd, canEdit, reload }: { merchantId: string; pd: ProfileData; canEdit: boolean; reload: () => void }) {
  const [busy, setBusy] = useState<DocType | "">("");
  const [msg, setMsg] = useState({ ok: true, text: "" });
  async function pick(type: DocType, file: File | undefined) {
    if (!file) return;
    const bad = validateDocument(file);
    if (bad) return setMsg({ ok: false, text: bad });
    setBusy(type);
    setMsg({ ok: true, text: "" });
    try {
      await uploadDocument(merchantId, type, file);
      setMsg({ ok: true, text: "Uploaded. RETURNi will review it." });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy("");
  }
  async function view(path: string) {
    try {
      window.open(await documentLink(path), "_blank", "noopener");
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }
  const outstanding = DOC_TYPES.filter((d) => d.required).filter((d) => {
    const doc = pd.documents.find((x) => x.type === d.type);
    return !doc || doc.status === "rejected";
  });
  const statusText = { pending: "Awaiting approval", active: "Verified", suspended: "Suspended", closed: "Closed" }[pd.status];
  return (
    <div>
      <Row label="Verification status" value={statusText} />
      <Row label="Outstanding requirements" value={outstanding.length ? `${outstanding.length} to provide` : "None"} />
      <ul className="mt-3 space-y-3">
        {DOC_TYPES.map((d) => {
          const doc = pd.documents.find((x) => x.type === d.type);
          return (
            <li key={d.type} className="rounded-xl border border-sage/60 p-3">
              <p className="text-sm font-medium">{d.label}</p>
              <p className="text-xs text-muted">{d.hint}</p>
              {doc ? (
                <p className="mt-1 text-xs">
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${doc.status === "approved" ? "bg-green-100 text-green-800" : doc.status === "rejected" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
                    {doc.status === "submitted" ? "Under review" : doc.status === "approved" ? "Approved" : "Rejected"}
                  </span>{" "}
                  <button type="button" className="underline" onClick={() => view(doc.path)}>{doc.fileName}</button>
                  <span className="text-muted"> · {fmtDate(doc.at)}</span>
                  {doc.status === "rejected" && doc.note && <span className="block text-red-700">Reason: {doc.note}</span>}
                </p>
              ) : (
                <p className="mt-1 text-xs text-muted">{d.required ? "Not provided yet" : "Optional, not provided"}</p>
              )}
              {canEdit && (
                <label className={`${btnGhost} mt-2 inline-block cursor-pointer text-xs`}>
                  {busy === d.type ? "Uploading…" : doc ? "Replace file" : "Upload file"}
                  <input type="file" accept="application/pdf,image/jpeg,image/png" className="sr-only" disabled={busy !== ""} onChange={(e) => { pick(d.type, e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {!canEdit && <div className="mt-3"><OwnerOnly /></div>}
      <p className="mt-3 text-xs text-muted">PDF, JPG or PNG, up to 5 MB. Files are private and only you and RETURNi can open them.</p>
      <Msg {...msg} />
    </div>
  );
}

/* ---------------- Support ---------------- */
function SupportCard({ merchantId }: { merchantId: string }) {
  const [cat, setCat] = useState<string>("problem");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: true, text: "" });
  async function send() {
    setBusy(true);
    setMsg({ ok: true, text: "" });
    try {
      await submitSupport(merchantId, cat, text);
      setText("");
      setMsg({ ok: true, text: "Sent. We will get back to you." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Contact support or report a problem</h3>
      <Field label="What is it about?" id="sup-cat">
        <select id="sup-cat" className={inputCls} value={cat} onChange={(e) => setCat(e.target.value)}>
          {SUPPORT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </Field>
      <Field label="Message" id="sup-msg">
        <textarea id="sup-msg" className={inputCls + " min-h-24"} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell us what happened and where." />
      </Field>
      <button type="button" className={btnPrimary} onClick={send} disabled={busy || text.trim().length < 10}>
        {busy ? "Sending…" : "Send to RETURNi support"}
      </button>
      <Msg {...msg} />
    </div>
  );
}

/* ---------------- Page ---------------- */
export default function MerchantProfilePage() {
  const router = useRouter();
  const settings = useSettings();
  const { data: md } = useMerchantData();
  const [merchantId, setMerchantId] = useState("");
  const [pd, setPd] = useState<ProfileData | null>(null);
  const [error, setError] = useState("");

  const load = useCallback((id: string) => {
    fetchProfileData(id).then(setPd).catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    getMyMerchant()
      .then((m) => {
        setMerchantId(m.id);
        load(m.id);
      })
      .catch((e: Error) => setError(e.message));
  }, [load]);

  async function logOut() {
    await createClient().auth.signOut();
    router.push("/merchant/login");
    router.refresh();
  }

  if (error || settings.loadError) {
    return (
      <div>
        <h1 className="text-2xl font-bold">My Business</h1>
        <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          Could not load your profile: {error || settings.loadError}
        </p>
      </div>
    );
  }
  if (!settings.loaded || !pd || !merchantId) {
    return (
      <div>
        <h1 className="text-2xl font-bold">My Business</h1>
        <p className="mt-2 text-sm text-muted">Loading…</p>
      </div>
    );
  }

  const s = settings.saved;
  const p = s.profile;
  const canEdit = pd.role === "owner";
  const verified = pd.status === "active";
  const statusLabel = { pending: "Pending approval", active: "Active", suspended: "Suspended", closed: "Closed" }[pd.status];

  // performance, from the same real data the dashboard uses
  const done = md ? md.transactions.filter((t) => t.status === "Completed") : [];
  const returning = md ? md.customers.filter((c) => c.purchases > 1).length : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Header */}
      <div className={`${cardCls} flex items-center gap-4`}>
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-sage/60 bg-surface-alt">
          {p.logoDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.logoDataUrl} alt="" className="h-full w-full object-contain" />
          ) : (
            <span className="text-xl font-bold text-brand-green">{p.name.slice(0, 1).toUpperCase()}</span>
          )}
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold">{p.name}</h1>
          <p className="text-sm text-muted">{verified ? "Verified Merchant · RETURNi" : "RETURNi merchant"}</p>
          <p className="mt-1 flex flex-wrap gap-2">
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${verified ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>{statusLabel}</span>
            <span className="rounded-full bg-surface-alt px-2 py-0.5 text-xs font-semibold capitalize text-muted">{pd.role}</span>
          </p>
        </div>
      </div>

      <nav aria-label="Profile sections" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
        {SECTIONS.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="whitespace-nowrap rounded-full border border-sage/60 bg-white px-3 py-1 text-xs font-medium text-brand-navy hover:bg-surface-alt">
            {label}
          </a>
        ))}
      </nav>

      {/* 1. Business profile */}
      <Section id="business" title="Business Profile" note="Your business identity, as customers and receipts show it.">
        <dl>
          <Row label="Business name" value={p.name} />
          <Row label="Category" value={p.category} />
          <Row label="Address" value={p.address} />
          <Row label="Branches" value={`${s.branches.filter((b) => b.active).length} active`} />
          <Row label="Phone" value={p.phone} />
          <Row label="WhatsApp" value={p.whatsapp} />
          <Row label="Email" value={p.email} />
          <Row label="Member since" value={fmtDate(pd.memberSince)} />
        </dl>
        <Link href="/merchant/settings" className={`${btnGhost} mt-3 inline-block`}>Edit business details, logo and branches</Link>
        <p className="mt-2 text-xs text-muted">The logo is saved on this device. A cover image is not available yet.</p>
      </Section>

      {/* 2. Account and security */}
      <Section id="account" title="Account & Security" note="Owner details, password and staff access.">
        <OwnerCard key={`${pd.owner.fullName ?? ""}|${pd.owner.phone ?? ""}`} pd={pd} canEdit={canEdit} onSaved={() => load(merchantId)} />
        <PasswordCard email={pd.owner.email ?? ""} canEdit={canEdit} />
        <div className="mt-6 border-t border-sage/40 pt-4">
          <h3 className="mb-2 text-sm font-semibold">Security</h3>
          <dl>
            <Row label="Two-factor authentication" value="Not available yet" />
            <Row label="Sign staff out after" value={`${s.security.sessionTimeoutMin} minutes`} />
            <Row label="Staff records" value={`${s.staff.filter((x) => x.active).length} active`} />
          </dl>
          <p className="mt-2 text-xs text-muted">
            Staff are recorded in Settings, but staff cannot sign in yet, so role limits are saved and not enforced. Everything on this page that changes the account is already limited to the owner.
          </p>
          <Link href="/merchant/settings" className={`${btnGhost} mt-3 inline-block`}>Manage staff and security options</Link>
        </div>
      </Section>

      {/* 3. RETURNi settings */}
      <Section id="returni" title="RETURNi Settings" note="How BackPay, Prices and Gold Drop work for your business.">
        <dl>
          <Row label="BackPay percentage" value={settings.backpay ? `${settings.backpay.ratePct}%` : ""} />
          <Row label="BackPay expiry" value={settings.backpay ? `${settings.backpay.expiryDays} days` : ""} />
          <Row label="Active RETURNi Prices offers" value={String(pd.activeOffers)} />
          <Row label="Gold Drop" value="Every sale earns the customer a weekly entry" />
          <Row label="Receipt footer" value={s.receipt.footer} />
          <Row label="WhatsApp receipts" value={<OnOff on={s.notifications.whatsappReceipts} />} />
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/merchant/backpay" className={btnGhost}>BackPay</Link>
          <Link href="/merchant/prices" className={btnGhost}>RETURNi Prices</Link>
          <Link href="/merchant/golddrop" className={btnGhost}>Gold Drop</Link>
          <Link href="/merchant/settings" className={btnGhost}>Receipts</Link>
        </div>
      </Section>

      {/* 4. Subscription and billing */}
      <Section id="billing" title="Subscription & Billing">
        {pd.subscription ? (
          <dl>
            <Row label="Current plan" value={pd.subscription.plan} />
            <Row label="Status" value={<span className="capitalize">{pd.subscription.status.replace("_", " ")}</span>} />
            <Row label="Price" value={`${usd(pd.subscription.amountCents)} ${pd.subscription.currency}`} />
            <Row label={pd.subscription.status === "cancelled" ? "Ended on" : "Next billing date"} value={pd.subscription.endsAt ? fmtDate(pd.subscription.endsAt) : ""} />
          </dl>
        ) : (
          <dl>
            <Row label="Current plan" value="Pilot" />
            <Row label="Status" value="No paid plan yet" />
          </dl>
        )}
        <p className="mt-3 rounded-xl bg-surface-alt px-3 py-2 text-xs text-muted">
          No payments or invoices have been recorded for your business. Online billing and invoices are not switched on yet. To upgrade or ask about a plan, contact support below.
        </p>
      </Section>

      {/* 5. Performance */}
      <Section id="performance" title="Business Performance" note="From your real sales records.">
        {md ? (
          <dl className="grid grid-cols-2 gap-3">
            {[
              ["Sales processed", `${done.length} · ${usd(done.reduce((a, t) => a + t.totalCents, 0))}`],
              ["Customers acquired", String(md.customers.length)],
              ["Returning customers", String(returning)],
              ["BackPay issued", usd(md.customers.reduce((a, c) => a + c.earnedCents, 0))],
              ["BackPay redeemed", usd(md.customers.reduce((a, c) => a + c.redeemedCents, 0))],
              ["Gold Drop entries", String(md.customers.reduce((a, c) => a + c.goldDropEntries, 0))],
              ["Active Prices offers", String(pd.activeOffers)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-surface-alt p-3">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="text-base font-bold">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted">Loading…</p>
        )}
        <Link href="/merchant/overview" className={`${btnGhost} mt-3 inline-block`}>Open full analytics</Link>
      </Section>

      {/* 6. Verification */}
      <Section id="verification" title="Verification & Compliance" note="Documents RETURNi needs to approve and verify your business.">
        <DocumentsCard merchantId={merchantId} pd={pd} canEdit={canEdit} reload={() => load(merchantId)} />
      </Section>

      {/* 7. Notifications */}
      <Section id="notifications" title="Notifications" note="Which alerts you and your customers receive.">
        <dl>
          <Row label="New customer alert" value={<OnOff on={s.notifications.newCustomerAlert} />} />
          <Row label="Large redemption alert" value={<OnOff on={s.notifications.largeRedemptionAlert} />} />
          <Row label="Customer reward alerts" value={<OnOff on={s.notifications.rewardAlerts} />} />
          <Row label="Expiry reminders" value={<OnOff on={s.notifications.expiryReminders} />} />
          <Row label="Promotional messages" value={<OnOff on={s.notifications.promotionalMessages} />} />
        </dl>
        <Link href="/merchant/settings" className={`${btnGhost} mt-3 inline-block`}>Change notification preferences</Link>
      </Section>

      {/* 8. Help and support */}
      <Section id="help" title="Help & Support">
        <SupportCard merchantId={merchantId} />
        {pd.openRequests > 0 && <p className="mt-2 text-xs text-muted">You have {pd.openRequests} open request{pd.openRequests === 1 ? "" : "s"}.</p>}
        <ul className="mt-4 divide-y divide-sage/40 text-sm">
          <li><a className="block py-2 underline" href="/how-it-works" target="_blank" rel="noopener">RETURNi Help Centre (how it works)</a></li>
          <li><a className="block py-2 underline" href="/terms" target="_blank" rel="noopener">Terms and conditions</a></li>
          <li><a className="block py-2 underline" href="/privacy" target="_blank" rel="noopener">Privacy policy</a></li>
        </ul>
        <button type="button" onClick={logOut} className={`${btnGhost} mt-3 w-full`}>Log out</button>
      </Section>
    </div>
  );
}
