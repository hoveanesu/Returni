import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RETURNi",
    short_name: "RETURNi",
    description: "Your BackPay, Gold Drop and RETURNi Prices in one place.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#F8FAF9",
    theme_color: "#2F7D32",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
