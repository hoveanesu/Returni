"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LeaderboardToggle({ visible }: { visible: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(visible);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(next: boolean) {
    setBusy(true);
    setError("");
    const { error: e } = await createClient().rpc("set_leaderboard_visibility", {
      p_visible: next,
    });
    setBusy(false);
    if (e) {
      setError("Could not save your choice. Please try again.");
      return;
    }
    setOn(next);
    router.refresh();
  }

  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-brand-green"
          checked={on}
          disabled={busy}
          onChange={(e) => change(e.target.checked)}
        />
        Show my name on the leaderboard
      </label>
      <p className="text-xs text-muted">
        Others see your first name and last initial only. If you turn this off you still
        keep your rank, shown to others as Private member.
      </p>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
