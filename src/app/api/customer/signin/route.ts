import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { toE164 } from "@/lib/zwphone";
import { rateLimit } from "@/lib/rate-limit";

// The same message for every failure, so nobody can tell which numbers have accounts.
const BAD = "Wrong number or password. If you have not set a password yet, use the link in your latest RETURNi receipt.";

const fail = (error: string, status: number) =>
  NextResponse.json({ ok: false, error }, { status });

export async function POST(req: Request) {
  const limited = rateLimit(req, "customer-signin", 15, 60_000);
  if (limited) return limited;

  let phone = "";
  let password = "";
  try {
    const b = (await req.json()) as { phone?: unknown; password?: unknown };
    phone = typeof b.phone === "string" ? b.phone : "";
    password = typeof b.password === "string" ? b.password : "";
  } catch {
    return fail("Invalid request.", 400);
  }

  const e164 = toE164(phone);
  if (!e164 || !password) return fail(BAD, 401);

  const admin = createAdminClient();
  const { data: customer } = await admin
    .from("customers")
    .select("profile_id")
    .eq("phone", e164)
    .maybeSingle();
  if (!customer?.profile_id) return fail(BAD, 401);

  const user = await admin.auth.admin.getUserById(customer.profile_id as string);
  const email = user.data.user?.email;
  if (user.error || !email) return fail(BAD, 401);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return fail(BAD, 401);

  return NextResponse.json({ ok: true });
}
