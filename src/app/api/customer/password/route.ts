import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";

const fail = (error: string, status: number) =>
  NextResponse.json({ ok: false, error }, { status });

// Set or change the password of the signed-in customer.
export async function POST(req: Request) {
  const limited = rateLimit(req, "customer-password", 10, 60_000);
  if (limited) return limited;

  let password = "";
  let confirm = "";
  try {
    const b = (await req.json()) as { password?: unknown; confirm?: unknown };
    password = typeof b.password === "string" ? b.password : "";
    confirm = typeof b.confirm === "string" ? b.confirm : "";
  } catch {
    return fail("Invalid request.", 400);
  }
  if (password.length < 8 || password.length > 72) {
    return fail("Your password must be 8 to 72 characters.", 400);
  }
  if (password !== confirm) return fail("The two passwords do not match.", 400);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("Please sign in again.", 401);

  // Only customer accounts can use this
  const { data: me } = await supabase.rpc("customer_overview");
  if (!me) return fail("Only customer accounts can change a password here.", 403);

  const admin = createAdminClient();
  const upd = await admin.auth.admin.updateUserById(auth.user.id, {
    password,
    app_metadata: { has_password: true },
  });
  if (upd.error) {
    console.error("password: update failed:", upd.error.message);
    return fail("We could not save your password. Please try again.", 500);
  }
  return NextResponse.json({ ok: true });
}
