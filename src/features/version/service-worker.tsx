"use client";

import { useEffect } from "react";

/**
 * Registers the worker that loads the app offline (ADR-0131), in production builds only: in
 * development it would keep serving chunks the dev server has replaced.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch(() => {
        // No worker means no offline start, nothing worse: the app works as before.
      });
  }, []);
  return null;
}

/** Deletes every cache this origin keeps (ADR-0131 §7). Used when signing out. */
export async function clearAppCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  for (const key of await caches.keys()) await caches.delete(key);
}
