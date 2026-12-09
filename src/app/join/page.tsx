import Link from "next/link";
import { Logo } from "@/components/Logo";
import { card } from "@/lib/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import JoinButton from "./JoinButton";

type Peek = { tokenId: string; customerId: string; phone: string; name: string | null };

function mask(phone: string): string {
  const d = phone.replace(/[^0-9]/g, "");
  return d.length >= 4 ? "â€¢â€¢â€¢ " + d.slice(-4) : "";
}

export const instant = false;

export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.t) ? sp.t[0] : sp.t;
  const token = typeof raw === "string" && /^[0-9a-f]{64}$/.test(raw) ? raw : null;

  let peek: Peek | null = null;
  let lookupFailed = false;
  if (token) {
    try {
      const { data, error } = await createAdminClient().rpc("peek_join_token", {
        p_token: token,
      });
      if (error) lookupFailed = true;
      else peek = (data as Peek | null) ?? null;
    } catch {
      lookupFailed = true;
    }
  }

  let title = "Join RETURNi";
  let message =
    "Your personal join link is in the WhatsApp receipt RETURNi sent you. Open that message and tap the link.";
  if (token && lookupFailed) {
    title = "We could not check your link";
    message = "Please try again in a moment.";
  } else if (token && !peek) {
    title = "This link has expired";
    message =
      "Join links work once and expire after 14 days. If you have already joined, open your account. Otherwise use the link in your latest RETURNi receipt.";
  }

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <Link href="/">
        <Logo className="text-xl" />
      </Link>

      {peek && token ? (
        <>
          <div className="mt-6 rounded-2xl bg-brand-navy p-5 text-white">
            <p className="text-sm text-sage">Welcome to RETURNi</p>
            <h1 className="mt-1 text-2xl font-bold">
              {peek.name ? "Hi " + peek.name.split(" ")[0] + ", " : "Hi, "}claim your rewards
            </h1>
            <p className="mt-2 text-sm">
              Join with the WhatsApp number ending {mask(peek.phone)}. The BackPay and Gold Drop
              entries from your purchases are waiting for you.
            </p>
          </div>
          <div className={`${card} mt-4`}>
            <JoinButton token={token} />
          </div>
        </>
      ) : (
        <div className={`${card} mt-6 space-y-3`}>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-sm text-muted">{message}</p>
          <Link href="/app" className="text-sm font-medium text-brand-green underline">
            Already joined? Open your account
          </Link>
        </div>
      )}
    </main>
  );
}


