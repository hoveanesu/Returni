"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Megaphone, Tag, Trophy, Wallet } from "lucide-react";
import NotificationCenter from "./NotificationCenter";

const TABS = [
  { href: "/app", label: "Overview", Icon: House },
  { href: "/app/backpay", label: "BackPay", Icon: Wallet },
  { href: "/app/golddrop", label: "Gold Drop", Icon: Trophy },
  { href: "/app/prices", label: "Prices", Icon: Tag },
  { href: "/app/engagement", label: "Engagement", Icon: Megaphone },
];

function isActive(href: string, path: string): boolean {
  if (href === "/app") return path === "/app";
  // Purchases opens from Overview but sits under BackPay, like the design.
  if (href === "/app/backpay") {
    return path.startsWith("/app/backpay") || path.startsWith("/app/purchases");
  }
  return path.startsWith(href);
}

export default function CustomerNav() {
  const path = usePathname();
  return (
    <>
    <NotificationCenter />
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-sage/60 bg-white pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {TABS.map(({ href, label, Icon }) => {
          const active = isActive(href, path);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={
                  "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium " +
                  (active ? "text-brand-green" : "text-muted")
                }
              >
                <Icon size={22} aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
    </>
  );
}
