import { intervalLabel } from "@/lib/config";
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "World Knowledge Quiz",
    short_name: "World Quiz",
    description: `A new general-knowledge quiz ${intervalLabel()}.`,
    start_url: "/?src=pwa",
    scope: "/",
    display: "standalone",
    background_color: "#050f2a",
    theme_color: "#050f2a",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
