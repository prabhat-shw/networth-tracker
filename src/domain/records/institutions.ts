/**
 * Institutions the household has already typed (#34, ADR-0086), for the account form's
 * suggestions. Pure. Read from the decrypted records on the device; nothing is stored or sent.
 */

/** Most suggestions offered at once. */
export const MAX_INSTITUTIONS = 50;

/**
 * Distinct institution names, most used first (then A–Z). Names that differ only in case or
 * spacing count as one, spelled the way it was most often typed (the first seen on a tie).
 */
export function knownInstitutions(
  records: readonly { institution?: string }[],
): string[] {
  const groups = new Map<string, Map<string, number>>();
  for (const r of records) {
    const name = r.institution?.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLowerCase();
    const spellings = groups.get(key) ?? new Map<string, number>();
    spellings.set(name, (spellings.get(name) ?? 0) + 1);
    groups.set(key, spellings);
  }
  const ranked = [...groups.values()].map((spellings) => {
    let best = "";
    let total = 0;
    for (const [name, n] of spellings) {
      total += n;
      if (n > (spellings.get(best) ?? 0)) best = name;
    }
    return { name: best, total };
  });
  ranked.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return ranked.slice(0, MAX_INSTITUTIONS).map((r) => r.name);
}
