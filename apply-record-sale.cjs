// Connects Record Sale to Supabase. Run once from the project folder:
//   node apply-record-sale.cjs
// It changes nothing unless every expected piece of code is found.
const fs = require("fs");
const path = require("path");

const pagePath = path.join("src", "app", "merchant", "page.tsx");
const libPath = path.join("src", "lib", "supabase", "sales.ts");

const lib = `import { createClient } from "@/lib/supabase/client";
import type { SaleItem } from "@/lib/types";

export type DbCustomer = {
  name: string | null;
  registered: boolean;
  purchases: number;
  backpay_cents: number;
};

export type DbSale = {
  duplicate: boolean;
  merchant_name: string;
  receipt_number: string;
  reference: string;
  purchased_at: string;
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  earned_cents: number;
  expires_at: string | null;
  gold_drop_entered: boolean;
  balance_cents: number;
};

export async function getMyMerchant() {
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error("Please sign in again.");
  const { data, error } = await supabase
    .from("merchants")
    .select("id, name")
    .eq("owner_id", auth.user.id)
    .maybeSingle();
  if (error || !data) throw new Error("No business is linked to this account.");
  return data as { id: string; name: string };
}

export async function lookupCustomer(merchantId: string, phone: string) {
  const { data, error } = await createClient().rpc("lookup_customer", {
    p_merchant_id: merchantId,
    p_phone: phone,
  });
  if (error) throw new Error(error.message);
  return data as DbCustomer | null;
}

export async function saveSale(sale: {
  merchantId: string;
  phone: string;
  name: string;
  consent: boolean;
  items: SaleItem[];
  discountCents: number;
  method: string;
  ref: string;
  key: string;
}) {
  const { data, error } = await createClient().rpc("record_sale", {
    p_merchant_id: sale.merchantId,
    p_phone: sale.phone,
    p_name: sale.name,
    p_consent: sale.consent,
    p_items: sale.items.map((i) => ({
      name: i.name,
      category: i.category,
      qty: i.qty,
      unit_cents: i.unitCents,
    })),
    p_discount_cents: sale.discountCents,
    p_payment_method: sale.method,
    p_external_ref: sale.ref,
    p_idempotency_key: sale.key,
  });
  if (error) throw new Error(error.message);
  return data as DbSale;
}
`;

const raw = fs.readFileSync(pagePath, "utf8");
const eol = raw.includes("\r\n") ? "\r\n" : "\n";
let src = raw.replace(/\r\n/g, "\n");

if (src.includes("@/lib/supabase/sales")) {
  console.log("Already applied. Nothing changed.");
  process.exit(0);
}

const missing = [];
function swap(label, pattern, replacement) {
  if (!pattern.test(src)) return missing.push(label);
  src = src.replace(pattern, () => replacement);
}

swap("react import", /import \{ useState \} from "react";/,
  'import { useEffect, useState } from "react";');

swap("store import", /import \{ useStore \} from "@\/components\/StoreProvider";/,
  'import { useStore } from "@/components/StoreProvider";\nimport { getMyMerchant, lookupCustomer, saveSale, type DbCustomer } from "@/lib/supabase/sales";');

swap("customer lookup", /const customer = normPhone \? findCustomer\(store, normPhone\) : null;/,
  `const [merchant, setMerchant] = useState<{ id: string; name: string } | null>(null);
  const [found, setFound] = useState<{ phone: string; data: DbCustomer | null } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getMyMerchant().then(setMerchant).catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!merchant || !normPhone) return;
    let cancelled = false;
    lookupCustomer(merchant.id, normPhone)
      .then((data) => {
        if (cancelled) return;
        setFound({ phone: normPhone, data });
        if (data?.registered) setConsent(true);
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [merchant, normPhone]);

  const db = found && found.phone === normPhone ? found.data : null;
  const customer = db
    ? {
        name: db.name ?? "Customer",
        registered: db.registered,
        purchases: db.purchases,
        backpayCents: db.backpay_cents,
      }
    : null;`);

swap("sale summary", /const calc = computeSale\(\s*store,[\s\S]*?\);\n/,
  `const baseCalc = computeSale(
    store,
    { phone: normPhone ?? "", items, discountCents },
    customer?.registered ?? false
  );
  const calc = {
    ...baseCalc,
    balanceBeforeCents: customer?.backpayCents ?? 0,
    balanceAfterCents: (customer?.backpayCents ?? 0) + baseCalc.earnedCents,
  };
`);

swap("preview totals", /const c = computeSale\(storeRef\.current, input, customer\?\.registered \?\? false\);/,
  "const c = calc;");

swap("preview merchant", /merchant: MOCK_MERCHANT\.name,/, 'merchant: merchant?.name ?? "",');
swap("preview branch", /branch: MOCK_MERCHANT\.branch,/, 'branch: "",');

swap("complete sale", /  function handleComplete\(\) \{[\s\S]*?(?=  function clearSale\(\))/,
  `  async function handleComplete() {
    if (saving || !preview) return;
    setError("");
    if (!merchant) {
      setPreview(null);
      setError("Your business details are still loading. Try again.");
      return;
    }
    setSaving(true);
    const input = buildInput();
    try {
      const sale = await saveSale({ ...input, merchantId: merchant.id });
      const goldDrop = sale.gold_drop_entered
        ? preview.registered
          ? ("active" as const)
          : ("pending" as const)
        : ("none" as const);

      setPreview(null);
      setDone({
        ...preview,
        isPreview: false,
        merchant: sale.merchant_name,
        receiptNo: sale.receipt_number,
        ref: sale.reference,
        dateTime: fmtDateTime(sale.purchased_at),
        subtotalCents: sale.subtotal_cents,
        discountCents: sale.discount_cents,
        totalCents: sale.total_cents,
        backpayEarnedCents: sale.earned_cents,
        balanceAfterCents: sale.balance_cents,
        expiresAt: sale.expires_at,
        goldDropEntry: goldDrop,
      });

      // Browser copy so Recent Transactions and the demo screens keep working.
      // Supabase is the real record.
      setMsg(null);
      const local = completeSale(storeRef.current, input);
      if (local.result.ok && !local.result.duplicate) {
        const tx = {
          ...local.result.tx,
          receiptNo: sale.receipt_number,
          ref: sale.reference,
          backpayEarnedCents: sale.earned_cents,
          balanceAfterCents: sale.balance_cents,
          goldDropEntry: goldDrop,
        };
        commit({
          ...local.store,
          transactions: [tx, ...local.store.transactions.slice(1)],
        });
        void queueReceipt(tx, consent).then(setMsg);
      }

      setFound(null);
      setPhone("");
      setName("");
      setConsent(false);
      setItems([]);
      setDiscountStr("");
      setMethod(PAYMENT_METHODS[0]);
      setRefInput("");
      setSaleKey(newKey());
    } catch (e) {
      setPreview(null);
      setError(\`Sale not confirmed: \${e instanceof Error ? e.message : "unknown error"}\`);
    } finally {
      setSaving(false);
    }
  }

`);

swap("redeem button", /onClick=\{\(\) => setShowRedeem\(true\)\}/,
  'onClick={() => setShowRedeem(true)}\n            disabled\n            title="Redemption is not connected to the database yet"');

swap("complete button", /<button className=\{btnPrimary\} onClick=\{handleComplete\}>\s*Complete sale\s*<\/button>/,
  `<button className={btnPrimary} onClick={handleComplete} disabled={saving}>
              {saving ? "Saving..." : "Complete sale"}
            </button>`);

if (missing.length) {
  console.log("NOTHING CHANGED. Could not find: " + missing.join(", "));
  process.exit(1);
}

fs.writeFileSync(libPath, lib.replace(/\n/g, eol));
fs.writeFileSync(pagePath, src.replace(/\n/g, eol));
console.log("Done. Updated " + pagePath + " and created " + libPath);
