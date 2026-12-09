"use client";

import { useEffect, useState } from "react";

export default function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const s = Math.floor(Math.max(0, new Date(to).getTime() - now) / 1000);
  const parts: [string, number][] = [
    ["Days", Math.floor(s / 86400)],
    ["Hours", Math.floor((s % 86400) / 3600)],
    ["Mins", Math.floor((s % 3600) / 60)],
    ["Secs", s % 60],
  ];

  return (
    <div className="grid grid-cols-4 gap-2" role="timer" aria-label="Time until the draw">
      {parts.map(([label, v]) => (
        <div key={label} className="rounded-xl bg-white/10 px-2 py-2 text-center">
          <p className="text-2xl font-bold tabular-nums">{String(v).padStart(2, "0")}</p>
          <p className="text-[10px] uppercase text-white/70">{label}</p>
        </div>
      ))}
    </div>
  );
}
