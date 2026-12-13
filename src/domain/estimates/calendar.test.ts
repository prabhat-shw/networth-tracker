import { describe, expect, it } from "vitest";
import {
  addMonths,
  daysBetween,
  monthEnd,
  monthPosition,
  stepsBetween,
} from "./calendar";

describe("calendar", () => {
  it("adds months, clamping to the month's end", () => {
    expect(addMonths("2025-01-31", 1)).toBe("2025-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2025-01-31", 2)).toBe("2025-03-31");
    expect(addMonths("2025-11-15", 3)).toBe("2026-02-15");
    expect(addMonths("2025-01-15", -1)).toBe("2024-12-15");
  });

  it("counts days and month ends", () => {
    expect(daysBetween("2024-02-01", "2024-03-01")).toBe(29);
    expect(daysBetween("2025-03-01", "2025-02-01")).toBe(-28);
    expect(monthEnd("2024-02-10")).toBe("2024-02-29");
  });

  it("places a date on an anchor's monthly anniversaries", () => {
    expect(monthPosition("2025-01-01", "2025-02-15")).toEqual({
      k: 1,
      d: 14,
      D: 28,
    });
    expect(monthPosition("2025-01-31", "2025-03-30")).toEqual({
      k: 1,
      d: 30,
      D: 31,
    });
    expect(monthPosition("2025-06-10", "2025-06-01").k).toBe(-1);
  });

  it("lists the steps in (after, upTo]", () => {
    expect(stepsBetween("2025-01-01", 3, "2025-01-01", "2025-12-31")).toEqual([
      "2025-04-01",
      "2025-07-01",
      "2025-10-01",
    ]);
    expect(stepsBetween("2000-01-01", 3, "2026-02-10", "2026-07-01")).toEqual([
      "2026-04-01",
      "2026-07-01",
    ]);
    expect(stepsBetween("2025-05-01", 12, "2025-01-01", "2026-05-01")).toEqual([
      "2025-05-01",
      "2026-05-01",
    ]);
  });
});
