import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchWithin, NoAnswer, within } from "./time-limit";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A fetch that never answers, as into a connected VPN with no network, until aborted. */
const hanging: typeof fetch = (_input, init) =>
  new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });

describe("within", () => {
  it("passes an answer that comes in time", async () => {
    await expect(within(100, Promise.resolve(1))).resolves.toBe(1);
  });

  it("rejects with NoAnswer, a TypeError, once the limit passes", async () => {
    const out = within(100, new Promise(() => {}));
    const check = expect(out).rejects.toBeInstanceOf(NoAnswer);
    await vi.advanceTimersByTimeAsync(100);
    await check;
    await expect(out).rejects.toBeInstanceOf(TypeError);
  });

  it("passes the promise's own failure", async () => {
    await expect(within(100, Promise.reject(new Error("x")))).rejects.toThrow(
      "x",
    );
  });
});

describe("fetchWithin", () => {
  it("aborts a request with no answer and rejects with NoAnswer", async () => {
    const spy = vi.fn(hanging);
    const out = fetchWithin(4_000, spy)("/api/x");
    const check = expect(out).rejects.toBeInstanceOf(NoAnswer);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(spy.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await check;
    expect(spy.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("returns an answer in time, keeps the caller's options, and stops the clock", async () => {
    const res = new Response("ok");
    const spy = vi.fn(async (_i: RequestInfo | URL, _o?: RequestInit) => res);
    const got = await fetchWithin(100, spy)("/x", { method: "POST" });
    expect(got).toBe(res);
    expect(spy.mock.calls[0][1]).toMatchObject({ method: "POST" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes a failed fetch as it is", async () => {
    const failed = new TypeError("Failed to fetch");
    const out = fetchWithin(100, () => Promise.reject(failed))("/x");
    await expect(out).rejects.toBe(failed);
  });

  it("still honours the caller's own abort", async () => {
    const mine = new AbortController();
    const out = fetchWithin(4_000, hanging)("/x", { signal: mine.signal });
    mine.abort(new Error("mine"));
    await expect(out).rejects.toThrow("mine");
  });
});
