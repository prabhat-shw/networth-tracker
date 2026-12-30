"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** Stops showing after this long even if the screen never changed (a link that went nowhere). */
export const PROGRESS_GIVE_UP_MS = 15_000;

/** The in-app screen a click leads to, or null if it stays here or leaves the app. */
export function screenOf(
  event: MouseEvent,
  here: string,
  origin: string,
): string | null {
  if (event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return null;
  const target = event.target instanceof Element ? event.target : null;
  const link = target?.closest("a[href]");
  if (!(link instanceof HTMLAnchorElement)) return null;
  if (link.target && link.target !== "_self") return null;
  if (link.hasAttribute("download")) return null;
  const url = new URL(link.href, origin);
  if (url.origin !== origin || url.pathname.startsWith("/api/")) return null;
  return url.pathname === here ? null : url.pathname;
}

/**
 * A thin bar at the top from a tap on an in-app link until the screen changes (#368), so a
 * slow screen change (offline, a hanging network) doesn't look like a broken link.
 */
export function Progress({
  path,
  giveUpMs = PROGRESS_GIVE_UP_MS,
}: {
  path: string;
  giveUpMs?: number;
}) {
  const [pending, setPending] = useState<string | null>(null);

  // A new screen ends the wait, and clicks are judged against it.
  useEffect(() => {
    setPending(null);
    const onClick = (event: MouseEvent) => {
      const next = screenOf(event, path, location.origin);
      if (next !== null) setPending(next);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [path]);

  useEffect(() => {
    if (pending === null) return;
    const timer = setTimeout(() => setPending(null), giveUpMs);
    return () => clearTimeout(timer);
  }, [pending, giveUpMs]);

  if (pending === null) return null;
  return (
    <output className="fixed inset-x-0 top-0 z-50 h-1 animate-pulse bg-[var(--chart-1)]">
      <span className="sr-only">Loading…</span>
    </output>
  );
}

export function NavigationProgress() {
  return <Progress path={usePathname() ?? "/"} />;
}
