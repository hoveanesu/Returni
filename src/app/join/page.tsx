import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { card } from "@/lib/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import JoinOptions from "./JoinOptions";

type Peek = {
  tokenId: string;
  customerId: string;
  phone: string;
  name: string | null;
  registered: boolean;
  profileId: string | null;
};

function mask(phone: string): string {
  const d = phone.replace(/[^0-9]/g, "");
  return d.length >= 4 ? "••• " + d.slice(-4) : "";
}

export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  await connection();

  // Already signed in as a customer on this device? Go straight to the app.
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (auth.user) {
    const { data: me } = await supabase.rpc("customer_overview");
    if (me) redirect("/app");
  }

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

  // Does the existing account already have a password?
  let hasPassword = false;
  if (peek?.registered && peek.profileId) {
    try {
      const u = await createAdminClient().auth.admin.getUserById(peek.profileId);
      hasPassword = u.data.user?.app_metadata?.has_password === true;
    } catch {
      hasPassword = false;
    }
  }

  let title = "Welcome to RETURNi";
  let message =
    "Sign in with your WhatsApp number and password. New to RETURNi? Your invitation link is in your latest RETURNi receipt on WhatsApp.";
  if (token && lookupFailed) {
    title = "We could not check your invitation";
    message = "Please try again in a moment, or sign in below.";
  } else if (token && !peek) {
    title = "This invitation has expired";
    message =
      "Each invitation link works once. Sign in below, or open your latest RETURNi receipt on WhatsApp for a fresh link.";
  }

  const first = peek?.name ? peek.name.trim().split(/\s+/)[0] : "";

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <Link href="/">
        <Logo className="text-xl" />
      </Link>

      {peek && token ? (
        <>
          <div className="mt-6 rounded-2xl bg-brand-navy p-5 text-white">
            <p className="text-sm text-sage">
              {peek.registered ? "Welcome back to RETURNi" : "Welcome to RETURNi"}
            </p>
            <h1 className="mt-1 text-2xl font-bold">
              {first ? "Hi " + first + ", " : "Hi, "}
              {peek.registered ? "open your account" : "claim your rewards"}
            </h1>
            <p className="mt-2 text-sm">
              Your account is your WhatsApp number ending {mask(peek.phone)}. Your BackPay and Gold
              Drop entries are waiting.
            </p>
          </div>
          <div className="mt-4">
            <JoinOptions
              token={token}
              maskedPhone={mask(peek.phone)}
              registered={peek.registered}
              hasPassword={hasPassword}
            />
          </div>
        </>
      ) : (
        <>
          <div className={`${card} mt-6 space-y-3`}>
            <h1 className="text-2xl font-bold">{title}</h1>
            <p className="text-sm text-muted">{message}</p>
          </div>
          <div className="mt-4">
            <JoinOptions token={null} maskedPhone="" registered={false} hasPassword={false} />
          </div>
        </>
      )}
    </main>
  );
}

