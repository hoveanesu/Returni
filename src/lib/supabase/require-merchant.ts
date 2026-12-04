import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function requireMerchant() {
  const supabase = await createClient();

  // Verify the authenticated user with Supabase.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/merchant/login");
  }

  // Confirm the user's merchant-owner role.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();

  if (
    profileError ||
    !profile ||
    profile.role !== "merchant_owner"
  ) {
    redirect("/merchant/login?error=unauthorized");
  }

  // Find the merchant owned by this authenticated user.
  const { data: merchant, error: merchantError } = await supabase
    .from("merchants")
    .select("*")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (merchantError || !merchant) {
    redirect("/merchant/login?error=no-merchant");
  }

  return {
    supabase,
    user,
    profile,
    merchant,
  };
}