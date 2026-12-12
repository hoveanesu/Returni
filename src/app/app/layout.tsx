import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { User } from "lucide-react";
import { Logo } from "@/components/Logo";
import CustomerNav from "@/components/customer/CustomerNav";
import Splash from "@/components/customer/Splash";
import SplashOverlay from "@/components/customer/SplashOverlay";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "RETURNi",
  appleWebApp: { capable: true, title: "RETURNi", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-icon-180.png" },
};

export const viewport: Viewport = {
  themeColor: "#2F7D32",
};

async function Shell({ children }: { children: React.ReactNode }) {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/join");

  return (
    <div className="min-h-screen bg-surface-alt pb-24">
      <header className="sticky top-0 z-10 bg-white px-4 py-2 shadow-sm">
        <div className="mx-auto flex min-h-9 max-w-md items-center justify-between">
          <Link href="/app">
            <Logo className="text-lg" />
          </Link>
          {/* The notification bell is drawn by NotificationCenter (inside CustomerNav)
              at the far right, so this icon leaves room for it. */}
          <Link
            href="/app/account"
            aria-label="My account"
            className="mr-10 flex size-9 items-center justify-center rounded-full text-brand-navy hover:bg-surface-alt"
          >
            <User size={22} aria-hidden="true" />
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-md p-4">{children}</main>
      <CustomerNav />
    </div>
  );
}

export default function CustomerLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SplashOverlay />
      <Suspense fallback={<Splash />}>
        <Shell>{children}</Shell>
      </Suspense>
    </>
  );
}
