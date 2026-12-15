import type { ReactNode } from "react";

/** A short message alone on the screen: loading, opening, or why the app can't open. */
export function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center p-8 text-center text-sm text-neutral-500">
      {children}
    </main>
  );
}
