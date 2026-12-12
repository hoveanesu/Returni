"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, Copy, MessageCircle, Music2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

// Draws a 9:16 "story" picture so a win can be posted on Instagram or TikTok.
function drawCard(headline: string, prize: string): Promise<Blob | null> {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#2F7D32");
  g.addColorStop(1, "#191A2E");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.fillStyle = "#FCD34D";
  ctx.font = "bold 76px sans-serif";
  ctx.fillText("RETURNi", W / 2, 260);
  ctx.font = "bold 220px sans-serif";
  ctx.fillText("🏆", W / 2, 700);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 150px sans-serif";
  ctx.fillText("GOLD DROP", W / 2, 940);
  ctx.font = "bold 90px sans-serif";
  ctx.fillText(headline, W / 2, 1100);
  // prize, wrapped to two lines
  ctx.fillStyle = "#FCD34D";
  ctx.font = "bold 84px sans-serif";
  const words = prize.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? cur + " " + w : w;
    if (ctx.measureText(t).width > W - 160 && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  lines.slice(0, 3).forEach((l, i) => ctx.fillText(l, W / 2, 1260 + i * 100));
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "56px sans-serif";
  ctx.fillText("Every purchase is a chance to win.", W / 2, 1640);
  ctx.fillText("Shop with RETURNi. Earn. Win.", W / 2, 1720);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

export default function ShareWin({
  winnerId,
  prize,
  inviteCode,
  headline,
  message,
}: {
  winnerId?: string;
  prize: string;
  inviteCode: string | null;
  headline: string;
  message: string;
}) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [openApp, setOpenApp] = useState<"Instagram" | "TikTok" | null>(null);

  const link = (typeof window === "undefined" ? "" : window.location.origin) + "/join";
  const text = message + " " + link + (inviteCode ? " (my code: " + inviteCode + ")" : "");

  function counted(rewardEntry: boolean) {
    const supabase = createClient();
    if (winnerId) supabase.rpc("record_win_share", { p_winner: winnerId }).then(() => undefined);
    if (rewardEntry) {
      // gives the existing invite entry (max 3 a week); the limit message is not shown here
      supabase.rpc("record_invite_share").then(() => router.refresh());
    }
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function social(channel: "Instagram" | "TikTok") {
    setBusy(true);
    setNote("");
    try {
      const blob = await drawCard(headline, prize);
      const file = blob ? new File([blob], "returni-gold-drop.png", { type: "image/png" }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text });
          counted(true);
          return;
        } catch {
          return; // the person closed the share sheet
        }
      }
      // Desktop or older phones: save the picture and copy the caption.
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "returni-gold-drop.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      const copied = await copyText();
      counted(true);
      setOpenApp(channel);
      setNote(
        "Picture saved" +
          (copied ? " and caption copied" : "") +
          ". Tap the button below to open " + channel + ", then add the picture and paste the caption.",
      );
    } finally {
      setBusy(false);
    }
  }

  // Opens the phone app if it is installed; otherwise the website after a moment.
  function launch(app: "Instagram" | "TikTok") {
    const scheme = app === "Instagram" ? "instagram://app" : "tiktok://";
    const web = app === "Instagram" ? "https://www.instagram.com/" : "https://www.tiktok.com/";
    const t = setTimeout(() => {
      if (!document.hidden) window.open(web, "_blank", "noopener,noreferrer");
    }, 1500);
    document.addEventListener("visibilitychange", () => clearTimeout(t), { once: true });
    window.location.href = scheme;
  }

  const btn =
    "flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold disabled:opacity-60";

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <a
          href={"https://wa.me/?text=" + encodeURIComponent(text)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => counted(true)}
          className={btn + " bg-[#25D366] text-white"}
        >
          <MessageCircle size={16} aria-hidden="true" /> WhatsApp
        </a>
        <button type="button" disabled={busy} onClick={() => social("Instagram")} className={btn + " bg-pink-600 text-white"}>
          <Camera size={16} aria-hidden="true" /> Instagram
        </button>
        <button type="button" disabled={busy} onClick={() => social("TikTok")} className={btn + " bg-black text-white"}>
          <Music2 size={16} aria-hidden="true" /> TikTok
        </button>
        <button
          type="button"
          onClick={async () => {
            const ok = await copyText();
            if (ok) counted(false);
            setNote(ok ? "Caption and link copied." : "Could not copy. Please copy it by hand.");
          }}
          className={btn + " border border-sage bg-white text-brand-navy"}
        >
          <Copy size={16} aria-hidden="true" /> Copy link
        </button>
      </div>
      {openApp && (
        <button type="button" onClick={() => launch(openApp)} className={btn + " w-full bg-white text-brand-navy"}>
          Open {openApp}
        </button>
      )}
      {note && (
        <p role="status" className="flex items-start gap-1.5 text-xs text-brand-navy">
          <Check size={14} className="mt-0.5 shrink-0 text-brand-green" aria-hidden="true" /> {note}
        </p>
      )}
    </div>
  );
}
