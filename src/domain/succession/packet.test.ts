import { describe, expect, it } from "vitest";
import type { SuccessionData } from "@/domain/records/succession";
import type { Entry } from "@/domain/records/typed";
import {
  blankContact,
  chipsOf,
  draftOf,
  draftProblem,
  monthsBetween,
  packetOf,
  packetsByAuthor,
} from "./packet";

const ME = "0a000000-0000-4000-8000-0000000000a1";
const YOU = "0b000000-0000-4000-8000-0000000000b1";

const data = (extra: Partial<SuccessionData> = {}): SuccessionData => ({
  memberId: ME,
  whereThings: "Will in the steel almirah",
  contacts: [],
  reviewedOn: "2026-01-10",
  ...extra,
});

describe("draft ↔ packet", () => {
  it("round-trips, trimming text and dropping blank rows", () => {
    const draft = {
      whereThings: "  Will in the almirah ",
      whatToDo: "   ",
      contacts: [
        { name: " Ravi ", role: "CA", phone: "", note: "" },
        blankContact(),
      ],
    };
    const packet = packetOf(draft, ME, "2026-12-09", "2026-06-01");
    expect(packet).toEqual({
      memberId: ME,
      whereThings: "Will in the almirah",
      whatToDo: undefined,
      contacts: [
        { name: "Ravi", role: "CA", phone: undefined, note: undefined },
      ],
      reviewedOn: "2026-12-09",
      printedOn: "2026-06-01",
    });
    expect(draftOf(packet)).toEqual({
      whereThings: "Will in the almirah",
      whatToDo: "",
      contacts: [{ name: "Ravi", role: "CA", phone: "", note: "" }],
    });
  });

  it("names what stops a save", () => {
    expect(draftProblem(draftOf())).toBe("empty");
    expect(draftProblem({ ...draftOf(), contacts: [blankContact()] })).toBe(
      "empty",
    );
    expect(
      draftProblem({
        ...draftOf(),
        contacts: [{ ...blankContact(), phone: "98200 00000" }],
      }),
    ).toBe("contact-without-name");
    expect(draftProblem({ ...draftOf(), whatToDo: "Call Ravi" })).toBeNull();
  });
});

describe("packetsByAuthor", () => {
  const entry = (
    id: string,
    value: SuccessionData,
    modifiedAt: string,
  ): Entry<SuccessionData> => ({
    id,
    modifiedAt,
    modifiedBy: value.memberId,
    result: { status: "ok", value, upgraded: false },
  });

  it("keeps each author's latest readable packet", () => {
    const old = entry("1", data({ whatToDo: "old" }), "2026-01-01T00:00:00Z");
    const now = entry("2", data({ whatToDo: "new" }), "2026-02-01T00:00:00Z");
    const theirs = entry("3", data({ memberId: YOU }), "2026-01-15T00:00:00Z");
    const broken: Entry<SuccessionData> = {
      id: "4",
      modifiedAt: "2026-03-01T00:00:00Z",
      modifiedBy: YOU,
      result: { status: "invalid", issues: [] } as never,
    };
    const map = packetsByAuthor([now, old, theirs, broken]);
    expect(map.get(ME)?.id).toBe("2");
    expect(map.get(YOU)?.id).toBe("3");
    expect(map.size).toBe(2);
  });
});

describe("chips", () => {
  it("counts whole months", () => {
    expect(monthsBetween("2025-10-15", "2026-12-14")).toBe(13);
    expect(monthsBetween("2025-10-15", "2026-12-15")).toBe(14);
    expect(monthsBetween("2026-12-09", "2026-12-09")).toBe(0);
  });

  it("flags a review after 12 months and edits after a print", () => {
    expect(chipsOf(data({ reviewedOn: "2026-01-10" }), "2026-12-09")).toEqual({
      reviewedMonthsAgo: undefined,
      editedSincePrint: false,
    });
    expect(
      chipsOf(
        data({ reviewedOn: "2025-10-01", printedOn: "2025-09-01" }),
        "2026-12-09",
      ),
    ).toEqual({ reviewedMonthsAgo: 14, editedSincePrint: true });
    expect(
      chipsOf(
        data({ reviewedOn: "2026-05-01", printedOn: "2026-05-01" }),
        "2026-12-09",
      ).editedSincePrint,
    ).toBe(false);
  });
});
