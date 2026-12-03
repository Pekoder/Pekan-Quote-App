import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "World Knowledge Quiz",
    short_name: "World Quiz",
    description: "A new general-knowledge quiz every two hours.",
    start_url: "/?src=pwa",
    scope: "/",
    display: "standalone",
    background_color: "#0b1d4a",
    theme_color: "#0b1d4a",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
