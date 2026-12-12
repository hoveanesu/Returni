import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { toE164 } from "@/lib/zwphone";
import { rateLimit } from "@/lib/rate-limit";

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

// Invitation-only registration. Needs the invitation link AND the invited number.
export async function POST(req: Request) {
  const limited = rateLimit(req, "join-register", 15, 60_000);
  if (limited) return limited;

  let token = "";
  let phone = "";
  let password = "";
  let confirm = "";
  try {
    const b = (await req.json()) as {
      token?: unknown;
      phone?: unknown;
      password?: unknown;
      confirm?: unknown;
    };
    token = typeof b.token === "string" ? b.token : "";
    phone = typeof b.phone === "string" ? b.phone : "";
    password = typeof b.password === "string" ? b.password : "";
    confirm = typeof b.confirm === "string" ? b.confirm : "";
  } catch {
    return fail("Invalid request.", 400);
  }

  if (!/^[0-9a-f]{64}$/.test(token)) return fail("This invitation link is not valid.", 400);
  if (password.length < 8 || password.length > 72) {
    return fail("Your password must be 8 to 72 characters.", 400);
  }
  if (password !== confirm) return fail("The two passwords do not match.", 400);

  const admin = createAdminClient();

  // 1. Check the invitation without using it up
  const peek = await admin.rpc("peek_join_token", { p_token: token });
  if (peek.error) {
    console.error("register: peek failed:", peek.error.message);
    return fail("We could not check your invitation. Please try again.", 500);
  }
  const t = peek.data as Peek | null;
  if (!t) return fail("This invitation has expired or was already used.", 410);

  // 2. The typed number must be the invited number
  const typed = toE164(phone);
  const invited = toE164(t.phone);
  if (!typed || !invited || typed !== invited) {
    return fail("That number does not match this invitation.", 403);
  }

  // 3. Create the account, or finish setting up an existing one
  let email = "";
  let userId: string | null = null;
  let createdNow = false;

  if (t.registered && t.profileId) {
    const existing = await admin.auth.admin.getUserById(t.profileId);
    if (existing.error || !existing.data.user?.email) {
      console.error("register: account lookup failed:", existing.error?.message);
      return fail("We could not find your account. Please contact RETURNi.", 500);
    }
    if (existing.data.user.app_metadata?.has_password === true) {
      return fail("You already have an account with this number. Please sign in.", 409);
    }
    email = existing.data.user.email;
    userId = t.profileId;
    const upd = await admin.auth.admin.updateUserById(userId, {
      password,
      app_metadata: { has_password: true },
    });
    if (upd.error) {
      console.error("register: set password failed:", upd.error.message);
      return fail("We could not save your password. Please try again.", 500);
    }
  } else {
    email = customerEmail(t.customerId);
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { has_password: true },
      user_metadata: { account_type: "customer", full_name: t.name ?? "", phone: t.phone },
    });
    if (created.error) {
      if (!/already|exists|registered/i.test(created.error.message)) {
        console.error("register: createUser failed:", created.error.message);
        return fail("We could not create your account. Please try again.", 500);
      }
      // An earlier attempt created the account but did not finish. Finish it now.
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (link.error || !link.data?.user) {
        console.error("register: recovery lookup failed:", link.error?.message);
        return fail("We could not create your account. Please try again.", 500);
      }
      userId = link.data.user.id;
      const upd = await admin.auth.admin.updateUserById(userId, {
        password,
        app_metadata: { has_password: true },
      });
      if (upd.error) {
        console.error("register: set password failed:", upd.error.message);
        return fail("We could not save your password. Please try again.", 500);
      }
    } else {
      userId = created.data.user.id;
      createdNow = true;
    }
  }

  // 4. Link the account to the customer's purchases, BackPay and Gold Drop entries
  const done = await admin.rpc("complete_join", {
    p_token_id: t.tokenId,
    p_profile_id: userId,
  });
  if (done.error) {
    console.error("register: complete_join failed:", done.error.message);
    if (createdNow && userId) await admin.auth.admin.deleteUser(userId);
    return fail("This invitation has already been used or has expired.", 410);
  }

  // 5. Sign this browser in
  const supabase = await createClient();
  const { error: signError } = await supabase.auth.signInWithPassword({ email, password });
  if (signError) {
    console.error("register: sign-in failed:", signError.message);
    return fail("Your account is ready. Please sign in with your number and password.", 500);
  }

  return NextResponse.json({ ok: true });
}
