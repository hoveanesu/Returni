"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

function MerchantLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    searchParams.get("error") === "unauthorized"
      ? "This account does not have merchant access."
      : searchParams.get("error") === "no-merchant"
        ? "No merchant business is linked to this account."
        : ""
  );
  const [loading, setLoading] = useState(false);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const supabase = createClient();
      console.log("LOGIN: Starting authentication");

      const { data, error: loginError } =
        await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

      if (loginError || !data.user) {
        setError("Invalid email or password. Please try again.");
        return;
      }

      // Confirm that this account has the merchant-owner role.
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .maybeSingle();

      console.log("NETRO PROFILE CHECK:", { userId: data.user.id, profile, profileError });

      if (profileError || !profile || profile.role !== "merchant_owner") {
        await supabase.auth.signOut();
        setError("This account is not authorised to access the merchant portal.");
        return;
      }

      // Confirm that a merchant business is linked to this account.
      const { data: merchant, error: merchantError } = await supabase
        .from("merchants")
        .select("id")
        .eq("owner_id", data.user.id)
        .maybeSingle();

        console.log("ANEASH MERCHANT CHECK:", {
          userId: data.user.id,
          merchant,
          merchantError,
        });
        
        console.log("ANEASH MERCHANT CHECK:", {
          userId: data.user.id,
          merchant,
          merchantError,
        });
        
        if (merchantError || !merchant) {
          await supabase.auth.signOut();
          setError("No merchant business is linked to this account.");
          return;
        }

      router.replace("/merchant/overview");
      router.refresh();
    } catch {
      setError("Unable to sign in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-5 py-12">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-gray-950">
            RETURNi
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            Merchant Portal
          </p>
        </div>

        <div className="mb-7">
          <h2 className="text-xl font-semibold text-gray-900">
            Welcome back
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            Sign in to manage your business.
          </p>
        </div>

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-sm font-medium text-gray-700"
            >
              Email address
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-lg border border-gray-300 px-4 py-3 text-gray-900 outline-none focus:border-black focus:ring-1 focus:ring-black"
              placeholder="you@business.com"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-medium text-gray-700"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-lg border border-gray-300 px-4 py-3 text-gray-900 outline-none focus:border-black focus:ring-1 focus:ring-black"
              placeholder="Enter your password"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-black px-4 py-3 font-semibold text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className="mt-7 text-center text-xs text-gray-500">
          Secure access for RETURNi merchants.
        </p>
      </div>
    </main>
  );
}
export default function MerchantLoginPage() {
  return (
    <Suspense fallback={<main className="p-8">Loading login...</main>}>
      <MerchantLoginForm />
    </Suspense>
  );
}
