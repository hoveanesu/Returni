import { useCallback, useEffect, useRef, useState } from "react";
import { MOCK_MERCHANT } from "./mock";
import { createClient } from "@/lib/supabase/client";

export type Branch = {
  id: string;
  name: string;
  address: string;
  phone: string;
  active: boolean;
};

export const ROLES = ["Owner", "Manager", "Cashier"] as const;
export type Role = (typeof ROLES)[number];

export type StaffMember = {
  id: string;
  name: string;
  phone: string;
  role: Role;
  active: boolean;
};

// Recorded now, enforced once staff login exists
export const PERMISSIONS: { label: string; roles: Role[] }[] = [
  { label: "Record sales", roles: ["Owner", "Manager", "Cashier"] },
  { label: "Redeem BackPay", roles: ["Owner", "Manager", "Cashier"] },
  { label: "Reverse transactions", roles: ["Owner", "Manager"] },
  { label: "View analytics", roles: ["Owner", "Manager"] },
  { label: "Manage customers", roles: ["Owner", "Manager"] },
  { label: "Manage prices and promotions", roles: ["Owner", "Manager"] },
  { label: "Edit BackPay rules", roles: ["Owner"] },
  { label: "Manage settings and staff", roles: ["Owner"] },
];

export const CATEGORIES = [
  "Grocery / Supermarket",
  "Clothing and fashion",
  "Restaurant / cafÃƒÂ©",
  "Fast food",
  "Electronics",
  "Salon and beauty",
  "Service business",
  "General retail",
  "Other",
];

export type Settings = {
  profile: {
    name: string;
    category: string;
    description: string;
    whatsapp: string;
    phone: string;
    email: string;
    address: string;
    logoDataUrl: string | null;
  };
  branches: Branch[];
  staff: StaffMember[];
  receipt: {
    footer: string;
    contactLine: string;
    showBranch: boolean;
    showBackPayBalance: boolean;
    showRegistrationLink: boolean;
  };
  notifications: {
    whatsappReceipts: boolean;
    rewardAlerts: boolean;
    expiryReminders: boolean;
    promotionalMessages: boolean;
    newCustomerAlert: boolean;
    largeRedemptionAlert: boolean;
  };
  security: {
    sessionTimeoutMin: number;
    requireApprovalForReversal: boolean;
    maskPhonesForCashiers: boolean;
  };
};

export const DEFAULT_SETTINGS: Settings = {
  profile: {
    name: MOCK_MERCHANT.name,
    category: CATEGORIES[0],
    description: "",
    whatsapp: "",
    phone: "",
    email: "",
    address: "",
    logoDataUrl: null,
  },
  branches: [
    { id: "br-1", name: MOCK_MERCHANT.branch, address: "", phone: "", active: true },
  ],
  staff: [
    { id: "st-owner", name: "Demo Owner", phone: "", role: "Owner", active: true },
  ],
  receipt: {
    footer: "Thank you for shopping with us. Every purchase deserves more.",
    contactLine: "",
    showBranch: true,
    showBackPayBalance: true,
    showRegistrationLink: true,
  },
  notifications: {
    whatsappReceipts: true,
    rewardAlerts: true,
    expiryReminders: true,
    promotionalMessages: false,
    newCustomerAlert: false,
    largeRedemptionAlert: true,
  },
  security: {
    sessionTimeoutMin: 30,
    requireApprovalForReversal: true,
    maskPhonesForCashiers: false,
  },
};

// Staff and logo are still kept in this browser (see notes in the Settings page)
// Staff and logo are still kept in this browser (see notes in the Settings page)
const KEY = "returni-settings-v1";
export type BackPayInfo = { ratePct: number; expiryDays: number };
export type SaveResult =
  | { ok: true; settings: Settings }
  | { ok: false; error: string };
type MerchantRow = {
  id: string;
  name: string;
  business_type: string | null;
  description: string | null;
  whatsapp: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  backpay_rate_bps: number;
  backpay_expiry_days: number;
};
type BranchRow = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  active: boolean;
};
type SettingsRow = {
  receipt_footer: string;
  receipt_contact_line: string;
  receipt_show_branch: boolean;
  receipt_show_backpay_balance: boolean;
  receipt_show_registration_link: boolean;
  notify_whatsapp_receipts: boolean;
  notify_reward_alerts: boolean;
  notify_expiry_reminders: boolean;
  notify_promotional: boolean;
  notify_new_customer: boolean;
  notify_large_redemption: boolean;
  session_timeout_min: number;
  require_approval_for_reversal: boolean;
  mask_phones_for_cashiers: boolean;
};
function readLocal(): { staff: StaffMember[]; logoDataUrl: string | null } {
  const d = DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Settings>;
      return {
        staff: Array.isArray(p.staff) && p.staff.length ? p.staff : d.staff,
        logoDataUrl: p.profile?.logoDataUrl ?? null,
      };
    }
  } catch {
    // storage unavailable: use defaults
  }
  return { staff: d.staff, logoDataUrl: null };
}
function writeLocal(s: Settings): boolean {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        staff: s.staff,
        profile: { logoDataUrl: s.profile.logoDataUrl },
      }),
    );
    return true;
  } catch {
    return false;
  }
}
async function fetchAll(): Promise<{
  settings: Settings;
  backpay: BackPayInfo;
  merchantId: string;
}> {
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("You are not signed in.");
  const { data: m, error: mErr } = await supabase
    .from("merchants")
    .select("*")
    .eq("owner_id", auth.user.id)
    .maybeSingle();
  if (mErr) throw new Error(mErr.message);
  if (!m) throw new Error("No merchant account was found for this login.");
  const merchant = m as MerchantRow;
  const [br, st] = await Promise.all([
    supabase
      .from("branches")
      .select("*")
      .eq("merchant_id", merchant.id)
      .order("created_at"),
    supabase
      .from("merchant_settings")
      .select("*")
      .eq("merchant_id", merchant.id)
      .maybeSingle(),
  ]);
  if (br.error) throw new Error(br.error.message);
  if (st.error) throw new Error(st.error.message);
  const d = DEFAULT_SETTINGS;
  const local = readLocal();
  const s = st.data as SettingsRow | null;
  const branchRows = (br.data ?? []) as BranchRow[];
  const settings: Settings = {
    profile: {
      name: merchant.name,
      category: merchant.business_type ?? d.profile.category,
      description: merchant.description ?? "",
      whatsapp: merchant.whatsapp ?? "",
      phone: merchant.phone ?? "",
      email: merchant.email ?? "",
      address: merchant.address ?? "",
      logoDataUrl: local.logoDataUrl,
    },
    branches: branchRows.length
      ? branchRows.map((b) => ({
          id: b.id,
          name: b.name,
          address: b.address ?? "",
          phone: b.phone ?? "",
          active: b.active,
        }))
      : d.branches,
    staff: local.staff,
    receipt: s
      ? {
          footer: s.receipt_footer,
          contactLine: s.receipt_contact_line,
          showBranch: s.receipt_show_branch,
          showBackPayBalance: s.receipt_show_backpay_balance,
          showRegistrationLink: s.receipt_show_registration_link,
        }
      : d.receipt,
    notifications: s
      ? {
          whatsappReceipts: s.notify_whatsapp_receipts,
          rewardAlerts: s.notify_reward_alerts,
          expiryReminders: s.notify_expiry_reminders,
          promotionalMessages: s.notify_promotional,
          newCustomerAlert: s.notify_new_customer,
          largeRedemptionAlert: s.notify_large_redemption,
        }
      : d.notifications,
    security: s
      ? {
          sessionTimeoutMin: s.session_timeout_min,
          requireApprovalForReversal: s.require_approval_for_reversal,
          maskPhonesForCashiers: s.mask_phones_for_cashiers,
        }
      : d.security,
  };
  return {
    settings,
    backpay: {
      ratePct: merchant.backpay_rate_bps / 100,
      expiryDays: merchant.backpay_expiry_days,
    },
    merchantId: merchant.id,
  };
}
export function useSettings() {
  const [saved, setSaved] = useState<Settings>(DEFAULT_SETTINGS);
  const [backpay, setBackpay] = useState<BackPayInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const merchantId = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then((r) => {
        if (cancelled) return;
        merchantId.current = r.merchantId;
        setSaved(r.settings);
        setBackpay(r.backpay);
        setLoaded(true);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : "Could not load settings.");
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const save = useCallback(async (next: Settings): Promise<SaveResult> => {
    const id = merchantId.current;
    if (!id) return { ok: false, error: "Settings have not finished loading." };
    try {
      const supabase = createClient();
      const now = new Date().toISOString();
      // 1. Business profile (secure function: cannot touch BackPay rules)
      const p = next.profile;
      const { error: pErr } = await supabase.rpc("update_merchant_profile", {
        p_merchant_id: id,
        p_name: p.name,
        p_business_type: p.category,
        p_description: p.description,
        p_whatsapp: p.whatsapp,
        p_phone: p.phone,
        p_email: p.email,
        p_address: p.address,
      });
      if (pErr) return { ok: false, error: `Profile not saved: ${pErr.message}` };
      // 2. Receipt, notification and security settings
      const { error: sErr } = await supabase.from("merchant_settings").upsert({
        merchant_id: id,
        receipt_footer: next.receipt.footer,
        receipt_contact_line: next.receipt.contactLine,
        receipt_show_branch: next.receipt.showBranch,
        receipt_show_backpay_balance: next.receipt.showBackPayBalance,
        receipt_show_registration_link: next.receipt.showRegistrationLink,
        notify_whatsapp_receipts: next.notifications.whatsappReceipts,
        notify_reward_alerts: next.notifications.rewardAlerts,
        notify_expiry_reminders: next.notifications.expiryReminders,
        notify_promotional: next.notifications.promotionalMessages,
        notify_new_customer: next.notifications.newCustomerAlert,
        notify_large_redemption: next.notifications.largeRedemptionAlert,
        session_timeout_min: next.security.sessionTimeoutMin,
        require_approval_for_reversal: next.security.requireApprovalForReversal,
        mask_phones_for_cashiers: next.security.maskPhonesForCashiers,
        updated_at: now,
      });
      if (sErr) return { ok: false, error: `Settings not saved: ${sErr.message}` };
      // 3. Branches: update the ones that exist, insert the new ones
      const { data: existing, error: eErr } = await supabase
        .from("branches")
        .select("id")
        .eq("merchant_id", id);
      if (eErr) return { ok: false, error: `Branches not saved: ${eErr.message}` };
      const have = new Set((existing ?? []).map((r) => r.id as string));
      for (const b of next.branches) {
        const fields = {
          name: b.name.trim(),
          address: b.address,
          phone: b.phone,
          active: b.active,
        };
        const res = have.has(b.id)
          ? await supabase
              .from("branches")
              .update({ ...fields, updated_at: now })
              .eq("id", b.id)
          : await supabase.from("branches").insert({ merchant_id: id, ...fields });
        if (res.error) {
          return { ok: false, error: `Branch not saved: ${res.error.message}` };
        }
      }
      // 4. Staff and logo stay in this browser for now
      if (!writeLocal(next)) {
        return {
          ok: false,
          error: "Saved to the database, but the logo is too large for this browser. Try a smaller logo.",
        };
      }
      // 5. Reload, so new branches get their real database ids
      const fresh = await fetchAll();
      setSaved(fresh.settings);
      setBackpay(fresh.backpay);
      return { ok: true, settings: fresh.settings };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Could not save settings.",
      };
    }
  }, []);
  return { saved, save, loaded, backpay, loadError };
}