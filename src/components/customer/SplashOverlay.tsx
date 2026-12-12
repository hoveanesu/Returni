"use client";

import { useEffect, useState } from "react";
import Splash from "./Splash";

const KEY = "returni-splash-seen";

// Shows the branded splash for a moment the first time the app opens in a session.
export default function SplashOverlay() {
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(KEY) === "1";
    } catch {
      seen = false;
    }
    if (seen) {
      setVisible(false);
      return;
    }
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      // storage unavailable: the splash simply shows each time
    }
    const t1 = setTimeout(() => setFading(true), 1300);
    const t2 = setTimeout(() => setVisible(false), 1800);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  if (!visible) return null;
  return (
    <div className="transition-opacity duration-500" style={{ opacity: fading ? 0 : 1 }}>
      <Splash />
    </div>
  );
}
