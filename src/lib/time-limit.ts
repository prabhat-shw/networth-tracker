/**
 * Time limits for asking the server (ADR-0131 §3, ADR-0132 §2). A phone in airplane mode with
 * Tailscale still connected doesn't fail a request to the tailnet: it hangs. Past the limit, no
 * answer counts as unreachable, the same as a fetch that throws.
 */

/** Session, vault, household list, wrap and sync's pull: answered in milliseconds at home. */
export const STARTUP_LIMIT_MS = 4_000;
/**
 * The same calls once one of them found the server unreachable in this page (#368): every
 * screen change asks again, and offline each would wait the full limit. Long enough for a
 * server that is back to answer at home.
 */
export const KNOWN_DOWN_LIMIT_MS = 500;
/** A push carries up to a batch of records, so its upload gets longer. */
export const PUSH_LIMIT_MS = 15_000;

/** No answer in time. A `TypeError`, like a failed fetch, so every unreachable check holds. */
export class NoAnswer extends TypeError {
  constructor(ms: number) {
    super(`no answer within ${ms} ms`);
    this.name = "NoAnswer";
  }
}

/** Settles as `promise` does, or rejects with `NoAnswer` once `ms` pass first. */
export function within<T>(ms: number, promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer(ms)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * A fetch that gives up when the response's headers haven't arrived within `ms`, and aborts the
 * request. Only the wait for an answer is limited: a slow body, once it has started, isn't.
 */
export function fetchWithin(
  ms: number,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const signal = init?.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    const timer = setTimeout(() => controller.abort(new NoAnswer(ms)), ms);
    try {
      return await fetcher(input, { ...init, signal });
    } catch (e) {
      throw controller.signal.aborted ? controller.signal.reason : e;
    } finally {
      clearTimeout(timer);
    }
  };
}
