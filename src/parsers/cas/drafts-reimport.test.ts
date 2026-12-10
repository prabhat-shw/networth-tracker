import { describe, expect, it } from "vitest";
import { existingOf } from "@/domain/import/dedupe";
import type { Household } from "@/domain/import/resolve";
import {
  type ImportRow,
  legWritesOf,
  NO_CHOICES,
  review,
  writesOf,
} from "@/domain/import/review";
import { type StoredRecord, typeRecords } from "@/domain/records/typed";
import { cams, folio, tx, universes } from "./cas-fixture";
import { camsRows } from "./drafts";

describe("re-importing a CAS", () => {
  const ME = "0a000000-0000-4000-8000-000000000001";
  const household: Household = {
    me: ME,
    members: [{ memberId: ME, name: "Test Investor" }],
    goals: [],
  };
  let n = 0;
  const id = () =>
    `0c000000-0000-4000-8000-${(++n).toString(16).padStart(12, "0")}`;
  const stored = (type: string, data: unknown): StoredRecord => ({
    id: id(),
    type: type as StoredRecord["type"],
    schemaVersion: 1,
    data,
    modifiedAt: "2026-12-10T00:00:00Z",
    modifiedBy: ME,
  });

  /** Reviews the rows against the store, then "writes" what the review says. */
  function importInto(store: StoredRecord[], rows: ImportRow[]) {
    const r = review(
      rows,
      household,
      existingOf(typeRecords(store)),
      NO_CHOICES,
    );
    const ids = new Map<number, string>();
    const included = r.rows.filter((s) => s.status === "draft" && s.include);
    writesOf(r).forEach((w, i) => {
      const rec = stored(w.type, w.data);
      if (w.id)
        store.splice(
          store.findIndex((s) => s.id === w.id),
          1,
          { ...rec, id: w.id },
        );
      else store.push(rec);
      ids.set(included[i].row, w.id ?? rec.id);
    });
    for (const lw of legWritesOf(r))
      for (const leg of lw.legs)
        store.push(
          stored("transaction", {
            ...leg,
            accountId: lw.id ?? ids.get(lw.row),
          }),
        );
    return r;
  }

  it("adds every record and leg once; the same statement again changes nothing", () => {
    const store: StoredRecord[] = [];
    const first = importInto(store, camsRows(cams([folio()]), universes));
    expect(first.rows[0]).toMatchObject({
      include: true,
      plan: { action: "create" },
    });
    expect(store.map((s) => s.type)).toEqual([
      "asset",
      "transaction",
      "transaction",
      "transaction",
    ]);

    const again = importInto(store, camsRows(cams([folio()]), universes));
    expect(again.rows[0]).toMatchObject({
      plan: { action: "skip", reason: "unchanged" },
      legs: [],
    });
    expect(legWritesOf(again)).toEqual([]);
    expect(store).toHaveLength(4);
  });

  it("adds only the new SIP from a later statement", () => {
    const store: StoredRecord[] = [];
    importInto(store, camsRows(cams([folio()]), universes));
    const later = folio({
      closingUnits: "25",
      navDate: "2026-12-05",
      value: 3300_00,
      transactions: [
        ...folio().transactions,
        tx("2026-12-01", "sip", "10", 1300_00),
      ],
    });
    const r = importInto(store, camsRows(cams([later]), universes));
    expect(r.rows[0]).toMatchObject({
      plan: { action: "update" },
      legs: [{ kind: "in", date: "2026-12-01", amount: 1300_00 }],
    });
    expect(store.filter((s) => s.type === "transaction")).toHaveLength(4);
    expect(store.filter((s) => s.type === "asset")).toHaveLength(1);
  });
});
