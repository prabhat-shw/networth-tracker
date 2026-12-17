import type { MetadataRoute } from "next";

/**
 * What a phone or computer needs to install the app (#352, ADR-0130). Public and the same for
 * everyone: nothing about the household belongs here. iPhones take their icon from `apple-icon.png`.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "NetWorth",
    short_name: "NetWorth",
    description: "Zero-knowledge household net-worth tracker",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // The light page colour (globals.css): the splash screen can't follow the theme.
    background_color: "#f9f9f7",
    theme_color: "#f9f9f7",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
