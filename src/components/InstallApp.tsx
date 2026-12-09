"use client";

import { useEffect, useState } from "react";
import { btnPrimary } from "@/lib/ui";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    setIos(/iPhone|iPad|iPod/.test(ua));
    setInstalled(
      window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true
    );
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) {
    return (
      <p className="rounded-xl bg-green-50 px-4 py-3 text-sm font-medium text-brand-green">
        The app is installed on this device. Open it from your home screen.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {prompt && (
        <button
          className={btnPrimary + " w-full"}
          onClick={async () => {
            await prompt.prompt();
            await prompt.userChoice;
            setPrompt(null);
          }}
        >
          Install the app
        </button>
      )}

      <div className="space-y-3 text-sm">
        <div className={ios ? "rounded-xl bg-surface-alt p-3" : "p-3"}>
          <p className="font-semibold">iPhone or iPad (Safari)</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted">
            <li>Tap the Share button at the bottom of Safari.</li>
            <li>Tap Add to Home Screen.</li>
            <li>Tap Add.</li>
          </ol>
        </div>
        <div className={!ios ? "rounded-xl bg-surface-alt p-3" : "p-3"}>
          <p className="font-semibold">Android (Chrome)</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted">
            <li>Tap Install the app above, or the three dots at the top right.</li>
            <li>Tap Install app (or Add to Home screen).</li>
          </ol>
        </div>
        <div className="p-3">
          <p className="font-semibold">Computer (Chrome or Edge)</p>
          <p className="mt-1 text-muted">
            Click the install icon at the right end of the address bar.
          </p>
        </div>
      </div>
    </div>
  );
}
