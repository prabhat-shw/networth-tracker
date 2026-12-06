/** A card's anchor, from its title: `Card` sets it, the index links to it. */
export const cardId = (title: string) =>
  `card-${title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;

/** Every Insights card in page order, with the short label its index chip shows. */
export const INSIGHT_CARDS: readonly { title: string; label: string }[] = [
  { title: "Contribution vs growth", label: "Growth" },
  { title: "Money-weighted return (XIRR)", label: "Returns" },
  { title: "Nominal vs real", label: "Real" },
  { title: "What changed this month", label: "This month" },
  { title: "Data hygiene", label: "Hygiene" },
  { title: "Nominees", label: "Nominees" },
  { title: "Concentration", label: "Concentration" },
  { title: "Liquidity ladder", label: "Liquidity" },
  { title: "Regular vs direct", label: "Regular vs direct" },
  { title: "After tax", label: "After tax" },
];

/**
 * A sticky row of chips, one per card (#227, ADR-0089): any card is one tap from the top of
 * Insights, so "1 tap to open an insight" (ADR-0017) holds without a long scroll.
 */
export function CardIndex() {
  return (
    <nav
      aria-label="Jump to a card"
      className="sticky top-0 z-10 -mx-4 flex gap-2 overflow-x-auto bg-[var(--page-bg)] px-4 py-2 sm:-mx-8 sm:flex-wrap sm:px-8"
    >
      {INSIGHT_CARDS.map((c) => (
        <a
          key={c.title}
          href={`#${cardId(c.title)}`}
          className="shrink-0 rounded-full border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700"
        >
          {c.label}
        </a>
      ))}
    </nav>
  );
}
