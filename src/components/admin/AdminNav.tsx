"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Counts = { pendingMerchants: number; receiptsToSend: number; documentsToReview: number; openRequests: number };

const ITEMS: { href: string; label: string; badge?: (c: Counts) => number }[] = [
  { href: "/admin/overview", label: "Overview" },
  { href: "/admin/merchants", label: "Merchants", badge: (c) => c.pendingMerchants + c.documentsToReview },
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/transactions", label: "Transactions" },
  { href: "/admin/backpay", label: "BackPay" },
  { href: "/admin/golddrop", label: "Gold Drop" },
  { href: "/admin/prices", label: "RETURNi Prices" },
  { href: "/admin/whatsapp", label: "WhatsApp" },
  { href: "/admin", label: "Receipts to send", badge: (c) => c.receiptsToSend },
  { href: "/admin/support", label: "Support", badge: (c) => c.openRequests },
  { href: "/admin/audit", label: "Audit log" },
];

export default function AdminNav() {
  const path = usePathname();
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    let off = false;
    const load = () =>
      createClient()
        .rpc("admin_counts")
        .then(({ data }) => {
          if (!off && data) setCounts(data as Counts);
        });
    load();
    const t = setInterval(load, 30000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, []);

  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
      {ITEMS.map((i) => {
        const active = i.href === "/admin" ? path === "/admin" : path.startsWith(i.href);
        const n = counts && i.badge ? i.badge(counts) : 0;
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center justify-between gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium ${
              active ? "bg-brand-green text-white" : "text-brand-navy hover:bg-surface-alt"
            }`}
          >
            {i.label}
            {n > 0 && (
              <span className={`rounded-full px-1.5 text-[11px] font-bold ${active ? "bg-white text-brand-green" : "bg-red-600 text-white"}`} aria-label={`${n} waiting`}>
                {n}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
