// Pull to refresh is off (#369): a reload drops the in-memory key and app lock asks again.
import { afterEach, describe, expect, it } from "vitest";
import "@/app/globals.css";

const overscrollY = (el: Element) => getComputedStyle(el).overscrollBehaviorY;

describe("page root overscroll", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("contains a pull-down at the page root, so the browser does not reload", () => {
    expect(overscrollY(document.documentElement)).toBe("contain");
    expect(overscrollY(document.body)).toBe("contain");
  });

  it("leaves inner scrollers (screens, sheets) with their default behaviour", () => {
    const sheet = document.createElement("dialog");
    sheet.className = "mt-auto";
    const list = document.createElement("div");
    list.style.overflowY = "auto";
    sheet.append(list);
    document.body.append(sheet);
    expect(overscrollY(sheet)).toBe("auto");
    expect(overscrollY(list)).toBe("auto");
  });
});
