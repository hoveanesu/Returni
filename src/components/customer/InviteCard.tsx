"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function InviteCard({
  code,
  used,
  perWeek,
}: {
  code: string;
  used: number;
  perWeek: number;
}) {
  const router = useRouter();
  const [error, setError] = useState("");

  // Customers join through the link in their first WhatsApp receipt, so the invite
  // points friends to the public page that explains how to start.
  const link = (typeof window === "undefined" ? "" : window.location.origin) + "/customers";
  const text =
    "I earn BackPay on every purchase with RETURNi and enter a weekly Gold Drop draw. " +
    "Ask for RETURNi at the till next time you shop. Learn more: " +
    link +
    " (my code: " +
    code +
    ")";
  const href = "https://wa.me/?text=" + encodeURIComponent(text);
  const full = used >= perWeek;

  // The link opens WhatsApp as normal. The tap is recorded alongside it.
  function recorded() {
    setError("");
    createClient()
      .rpc("record_invite_share")
      .then(({ error: e }) => {
        if (e) setError("Could not record your invite. Please try again.");
        router.refresh();
      });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5" aria-label={used + " of " + perWeek + " invite entries earned"}>
        {Array.from({ length: perWeek }).map((_, i) => (
          <span
            key={i}
            className={
              "h-2 flex-1 rounded-full " + (i < used ? "bg-white" : "bg-white/25")
            }
          />
        ))}
      </div>
      <p className="text-xs text-white/85">
        {full
          ? "You have earned all " + perWeek + " invite entries this week. They reset after the draw."
          : used + " of " + perWeek + " invite entries earned this week."}
      </p>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={recorded}
        className="block rounded-xl bg-white px-4 py-2.5 text-center text-sm font-semibold text-brand-green hover:opacity-90"
      >
        Send on WhatsApp
      </a>
      {error && (
        <p role="alert" className="text-xs text-white">
          {error}
        </p>
      )}
    </div>
  );
}
