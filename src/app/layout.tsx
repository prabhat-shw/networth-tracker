import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { DemoBanner } from "@/features/version/demo-banner";
import { NavigationProgress } from "@/features/version/navigation-progress";
import { ServiceWorker } from "@/features/version/service-worker";
import { UpdateBanner } from "@/features/version/update-banner";
import "./globals.css";

export const metadata: Metadata = {
  title: "NetWorth",
  description: "Zero-knowledge household net-worth tracker",
  // iPhone and iPad: the name under the icon, and its own window (ADR-0130).
  appleWebApp: { capable: true, title: "NetWorth", statusBarStyle: "default" },
};

// The page colours from globals.css, so an installed window's title bar matches.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f9f9f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0d0d" },
  ],
};

// Explicit props rather than Next's generated `LayoutProps`, so `tsc --noEmit` passes on a
// clean checkout without first running `next build` to emit .next/types.
export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Render every page per request: a prerendered page can't carry the CSP nonce (ADR-0122).
  await connection();
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <DemoBanner />
        <NavigationProgress />
        {children}
        <UpdateBanner />
        <ServiceWorker />
      </body>
    </html>
  );
}
