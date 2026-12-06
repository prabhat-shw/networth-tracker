/**
 * Commission drag (#29, ADR-0085): what a regular-plan mutual fund has cost the household
 * against its direct-plan twin, "since we have prices" (ADR-0071 §8). Pure. NAV ratios are
 * dimensionless growth factors in float64; each money result is rounded half-up to the paisa
 * once (ADR-0071 §3).
 *
 * The twin comes from the AMFI universe's names, which the device downloads whole, so pairing
 * names no holding (ADR-0005). The baseline is the oldest stored AMFI file, one fixed request.
 */
import type { Paise } from "../money";
import { marketValue } from "../prices/price";
import type { Universe } from "../prices/universe";
import type { AssetData } from "../records/asset";

/** Below this the two NAV pairs are too close together to say anything. */
export const MIN_WINDOW_DAYS = 30;

const days = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );

/** The scheme without its plan words, so a regular name and its direct twin meet. */
function baseKey(name: string): { key: string; direct: boolean } {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ");
  const direct = words.includes("direct");
  const key = words
    .filter((w) => !["direct", "regular", "plan", "option"].includes(w))
    .join(" ");
  return { key, direct };
}

/**
 * Regular-plan code → its direct twin, for every scheme in the universe that has one. AMFI
 * names a regular plan either "Regular Plan" or nothing at all ("… Fund - Growth"); the twin
 * says "Direct". When AMFI lists two direct codes for one name, the lowest code wins.
 */
export function directTwins(u: Universe): Map<string, string> {
  const directs = new Map<string, string>();
  const regulars: [string, string][] = [];
  for (const [code, name] of Object.entries(u.names ?? {})) {
    const { key, direct } = baseKey(name);
    if (!key) continue;
    if (!direct) regulars.push([code, key]);
    else {
      const cur = directs.get(key);
      if (cur === undefined || Number(code) < Number(cur))
        directs.set(key, code);
    }
  }
  const twins = new Map<string, string>();
  for (const [code, key] of regulars) {
    const twin = directs.get(key);
    if (twin !== undefined) twins.set(code, twin);
  }
  return twins;
}

/** A code's NAV and its own date, or undefined when unlisted or zero. */
function nav(
  u: Universe,
  code: string,
): { nav: number; date: string } | undefined {
  if (!Object.hasOwn(u.prices, code)) return undefined;
  const n = Number(u.prices[code]);
  if (!(n > 0)) return undefined;
  const date = u.dates && Object.hasOwn(u.dates, code) ? u.dates[code] : u.date;
  return { nav: n, date };
}

export interface DragLine {
  id: string;
  name: string;
  /** The direct twin's AMFI name. */
  twin: string;
  /** Today's value in the regular plan. */
  value: Paise;
  /** What the same money would be worth in the direct plan, minus `value`. */
  drag: Paise;
  /** The date the comparison starts: the later of the purchase and the baseline. */
  since: string;
}

export interface CommissionDrag {
  lines: DragLine[];
  total: Paise;
  /** The baseline NAV date: no comparison reaches back further than this. */
  baseline: string;
  /** Regular-plan holdings with no direct twin, or no NAV in one of the two files. */
  unpaired: number;
}

export type DragResult =
  | { status: "ok"; drag: CommissionDrag }
  /** No regular-plan fund is held, so there is nothing to compare. */
  | { status: "none" }
  /** The stored history is shorter than `MIN_WINDOW_DAYS`; `readyOn` is when it won't be. */
  | { status: "short"; readyOn: string };

export interface DragHolding {
  id: string;
  data: AssetData;
}

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

/**
 * Drag per regular-plan fund and in total. For a lot bought before the baseline, the direct
 * plan's growth relative to the regular one is read straight off the two NAV pairs. For a lot
 * bought later, that relative growth is spread evenly per day (the expense-ratio gap is close
 * to constant) and applied for the days it has been held. A fund without lots is treated as
 * held since the baseline.
 */
export function commissionDrag(
  holdings: readonly DragHolding[],
  today: Universe,
  baseline: Universe,
): DragResult {
  const twins = directTwins(today);
  // The scheme code outranks the form's plan field: a code with a direct twin is regular.
  const regular = holdings.filter(
    ({ data }) =>
      data.kind === "mutualFund" &&
      data.includeInNetWorth &&
      data.instrument.source === "amfi" &&
      (data.plan === "regular" || twins.has(data.instrument.code)),
  );
  if (regular.length === 0) return { status: "none" };
  if (days(baseline.date, today.date) < MIN_WINDOW_DAYS)
    return {
      status: "short",
      readyOn: addDays(baseline.date, MIN_WINDOW_DAYS),
    };

  const lines: DragLine[] = [];
  let unpaired = 0;
  for (const { id, data } of regular) {
    if (data.kind !== "mutualFund") continue;
    const code = data.instrument.code;
    const twin = twins.get(code);
    const r0 = nav(baseline, code);
    const r1 = nav(today, code);
    const d0 = twin === undefined ? undefined : nav(baseline, twin);
    const d1 = twin === undefined ? undefined : nav(today, twin);
    const window = r0 && r1 ? days(r0.date, r1.date) : 0;
    if (!twin || !r0 || !r1 || !d0 || !d1 || window < MIN_WINDOW_DAYS) {
      unpaired++;
      continue;
    }
    const relative = d1.nav / d0.nav / (r1.nav / r0.nav);
    const perDay = relative ** (1 / window);
    const lots = data.lots ?? [
      { quantity: data.quantity, acquired: r0.date, cost: 0 },
    ];
    let value = 0;
    let drag = 0;
    let since = r1.date;
    for (const lot of lots) {
      const start = lot.acquired > r0.date ? lot.acquired : r0.date;
      if (start < since) since = start;
      const v = marketValue(lot.quantity, today.prices[code]);
      const held = Math.max(days(start, r1.date), 0);
      value += v;
      drag += v * (perDay ** held - 1);
    }
    lines.push({
      id,
      name: data.name,
      twin: today.names?.[twin] ?? twin,
      value,
      drag: Math.round(drag),
      since,
    });
  }
  lines.sort((a, b) => b.drag - a.drag);
  return {
    status: "ok",
    drag: {
      lines,
      total: lines.reduce((t, l) => t + l.drag, 0),
      baseline: baseline.date,
      unpaired,
    },
  };
}
