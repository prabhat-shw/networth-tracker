"use client";

import { useEffect, useState } from "react";
import {
  type BenchmarkSeries,
  benchmarkSeries,
} from "@/domain/insights/benchmark";

export type BenchmarkState =
  | { status: "loading" }
  | { status: "ok"; points: BenchmarkSeries["points"] }
  | { status: "unavailable" };

/**
 * The Nifty 50 series for Insights (ADR-0080): one fixed request for the whole series, the
 * same for every household, so it names no date and no holding. The browser revalidates it
 * with its ETag; offline or not yet loaded, the benchmark row says so.
 */
export function useBenchmark(): BenchmarkState {
  const [state, setState] = useState<BenchmarkState>({ status: "loading" });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/prices/benchmark", {
          credentials: "same-origin",
        });
        if (!res.ok) throw new Error(String(res.status));
        const { points } = benchmarkSeries.parse(await res.json());
        if (live) setState({ status: "ok", points });
      } catch {
        if (live) setState({ status: "unavailable" });
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return state;
}
