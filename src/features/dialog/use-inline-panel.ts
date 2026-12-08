"use client";

import { useLayoutEffect, useRef } from "react";
import { focusPageHeading } from "./use-modal";

/**
 * Focus for a non-modal panel that renders inline and unmounts to close (#240, ADR-0093):
 * "Check their code", "Confirm it's you", "Remove a way back in". No trap: the page around
 * stays reachable. On mount, and whenever `step` changes while focus has fallen out of the
 * panel (a pressed button swapped for "Adding…"), focus moves to its `[data-autofocus]`
 * element, else to the panel itself, which then reads its label: never to a confirming
 * action, so a stray Enter can't approve a code or remove a method. On close, focus goes back
 * to whatever held it when the panel appeared, or the page heading if that is gone. Focus the
 * person moved elsewhere is never taken back.
 */
export function useInlinePanel<T extends HTMLElement>(step?: unknown) {
  const panel = useRef<T>(null);
  const opener = useRef<HTMLElement | null>(null);

  // Declared first so it records the opener before the effect below moves focus in.
  useLayoutEffect(() => {
    const p = panel.current;
    const a = document.activeElement;
    if (a instanceof HTMLElement && a !== document.body && !p?.contains(a))
      opener.current = a;
    // A layout cleanup runs before React detaches the panel, so focus is still where it was.
    return () => {
      const now = document.activeElement;
      const ours = !now || now === document.body || !!p?.contains(now);
      if (!ours) return;
      setTimeout(() => {
        const n = document.activeElement;
        if (n && n !== document.body && n.isConnected) return;
        const o = opener.current;
        if (o?.isConnected && !o.matches(":disabled")) o.focus();
        else focusPageHeading();
      });
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refocus on each new step
  useLayoutEffect(() => {
    const p = panel.current;
    const a = document.activeElement;
    if (!p || (a && p.contains(a))) return;
    const target = p.querySelector<HTMLElement>("[data-autofocus]") ?? p;
    if (target === p && !p.hasAttribute("tabindex")) p.tabIndex = -1;
    target.focus();
  }, [step]);

  return panel;
}
