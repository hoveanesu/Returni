"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { btnPrimary, card } from "@/lib/ui";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function InstallButton() {
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) {
      setInstalled(true);
      return;
    }
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as InstallEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return null;

  async function download() {
    if (installEvent) {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      setInstallEvent(null);
      return;
    }
    setHelp((v) => !v);
  }

  return (
    <section className={`${card} space-y-3`}>
      <div className="flex items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-green text-white">
          <Download size={22} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold">Get the RETURNi app</p>
          <p className="text-xs text-muted">One tap from your home screen. No app store needed.</p>
        </div>
      </div>
      <button className={btnPrimary + " w-full"} onClick={download}>
        Download now
      </button>
      {help && (
        <div className="rounded-xl bg-surface-alt px-3 py-2 text-xs text-muted">
          {ios ? (
            <p>
              On iPhone: tap the Share button in Safari, then choose &quot;Add to Home Screen&quot;.
            </p>
          ) : (
            <p>
              Tap the browser menu (the three dots), then &quot;Install app&quot; or &quot;Add to
              Home screen&quot;. If you opened this from WhatsApp, first choose &quot;Open in
              Chrome&quot; from the menu.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
