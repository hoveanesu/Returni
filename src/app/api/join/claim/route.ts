import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const fail = (error: string, status: number) =>
  NextResponse.json({ ok: false, error }, { status });

// The account email is invisible to customers. It is never shown or used to send mail.
function customerEmail(customerId: string): string {
  const domain = process.env.CUSTOMER_EMAIL_DOMAIN || "example.com";
  return "c-" + customerId + "@" + domain;
}

type Peek = {
  tokenId: string;
  customerId: string;
  phone: string;
  name: string | null;
  registered: boolean;
  profileId: string | null;
};

// One link, one tap: a new customer gets an account, a returning customer is signed in.
export async function POST(req: Request) {
  let token = "";
  try {
    const b = (await req.json()) as { token?: unknown };
    token = typeof b.token === "string" ? b.token : "";
  } catch {
    return fail("Invalid request.", 400);
  }
  if (!/^[0-9a-f]{64}$/.test(token)) return fail("This link is not valid.", 400);

  const admin = createAdminClient();

  // 1. Check the link without using it up
  const peek = await admin.rpc("peek_join_token", { p_token: token });
  if (peek.error) {
    console.error("join: peek failed:", peek.error.message);
    return fail("We could not check your link. Please try again.", 500);
  }
  const t = peek.data as Peek | null;
  if (!t) return fail("This link has expired or was already used.", 410);

  // 2. Find or create the customer's account
  let email = "";
  let userId: string | null = null;
  let createdNow = false;

  if (t.registered && t.profileId) {
    const existing = await admin.auth.admin.getUserById(t.profileId);
    if (existing.error || !existing.data.user?.email) {
      console.error("join: account lookup failed:", existing.error?.message);
      return fail("We could not find your account. Please contact RETURNi.", 500);
    }
    email = existing.data.user.email;
    userId = t.profileId;
  } else {
    email = customerEmail(t.customerId);
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { account_type: "customer", full_name: t.name ?? "", phone: t.phone },
    });
    if (created.error) {
      if (!/already|exists|registered/i.test(created.error.message)) {
        console.error("join: createUser failed:", created.error.message);
        return fail("We could not create your account. Please try again.", 500);
      }
    } else {
      userId = created.data.user.id;
      createdNow = true;
    }
  }

  // 3. A one-time sign-in for that account
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error || !link.data?.properties?.hashed_token) {
    console.error("join: generateLink failed:", link.error?.message);
    return fail("We could not sign you in. Please try again.", 500);
  }
  userId = userId ?? link.data.user.id;

  // 4. Use the link up and attach the account (all or nothing)
  const done = await admin.rpc("complete_join", {
    p_token_id: t.tokenId,
    p_profile_id: userId,
  });
  if (done.error) {
    console.error("join: complete_join failed:", done.error.message);
    if (createdNow && userId) await admin.auth.admin.deleteUser(userId);
    return fail("This link has already been used or has expired.", 410);
  }

  // 5. Sign this browser in
  const supabase = await createClient();
  const { error: otpError } = await supabase.auth.verifyOtp({
    token_hash: link.data.properties.hashed_token,
    type: "magiclink",
  });
  if (otpError) {
    console.error("join: sign-in failed:", otpError.message);
    return fail("Your account is ready, but we could not sign you in. Please contact RETURNi.", 500);
  }

  return NextResponse.json({ ok: true, name: t.name });
}
