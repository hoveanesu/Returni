import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import CustomerNav from "@/components/customer/CustomerNav";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "RETURNi",
  appleWebApp: { capable: true, title: "RETURNi", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-icon-180.png" },
};

export const viewport: Viewport = {
  themeColor: "#2F7D32",
};

export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/join");

  return (
    <div className="min-h-screen bg-surface-alt pb-24">
      <header className="sticky top-0 z-10 bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto max-w-md">
          <Link href="/app">
            <Logo className="text-lg" />
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-md p-4">{children}</main>
      <CustomerNav />
    </div>
  );
}
