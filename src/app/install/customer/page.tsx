import Link from "next/link";
import { Logo } from "@/components/Logo";
import InstallApp from "@/components/InstallApp";
import { card } from "@/lib/ui";

export const metadata = {
  title: "Get the RETURNi app",
  manifest: "/customer.webmanifest",
  icons: { apple: "/icons/apple-touch-icon.png" },

};

export default function InstallPage() {
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-8">
      <Link href="/">
        <Logo className="text-xl" />
      </Link>
      <section className={`${card} space-y-4`}>
        <div>
          <h1 className="text-xl font-bold">Get the RETURNi app</h1>
          <p className="mt-1 text-sm text-muted">Add RETURNi to your phone to see your BackPay, prices and Gold Drop entries in one tap.</p>
        </div>
        <InstallApp />
        <Link href="/join" className="block text-center text-sm font-medium text-brand-green underline">
          Or open it in your browser
        </Link>
      </section>
    </main>
  );
}

export const viewport = { themeColor: "#2f7d32" };
