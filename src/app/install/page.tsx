import Link from "next/link";
import { Logo } from "@/components/Logo";
import { card } from "@/lib/ui";

export const metadata = { title: "Get the RETURNi app" };

export default function InstallIndex() {
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-8">
      <Link href="/">
        <Logo className="text-xl" />
      </Link>
      <h1 className="text-2xl font-bold">Get the RETURNi app</h1>
      <Link href="/install/merchant" className={`${card} block hover:border-brand-green`}>
        <p className="font-semibold">I run a business</p>
        <p className="text-sm text-muted">Record sales and manage BackPay, prices and promotions.</p>
      </Link>
      <Link href="/install/customer" className={`${card} block hover:border-brand-green`}>
        <p className="font-semibold">I am a customer</p>
        <p className="text-sm text-muted">See your BackPay, RETURNi Prices and Gold Drop entries.</p>
      </Link>
    </main>
  );
}
