import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { DemoBanner } from "@/features/version/demo-banner";
import { UpdateBanner } from "@/features/version/update-banner";
import "./globals.css";

export const metadata: Metadata = {
  title: "NetWorth",
  description: "Zero-knowledge household net-worth tracker",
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
        {children}
        <UpdateBanner />
      </body>
    </html>
  );
}
