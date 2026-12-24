/**
 * Every security header the app sends, in one place (ADR-0122): home, staging and E2E get
 * the same set from Next itself, not from Caddy. No third-party origin appears anywhere.
 */
type Directives = Record<string, readonly string[]>;

const serialise = (d: Directives) =>
  Object.entries(d)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");

/**
 * The policy for pages. The nonce covers Next's inline bootstrap scripts. There is no
 * `'strict-dynamic'`: it would let any script we run load more code from any origin, which
 * is the malicious-dependency case this policy is for.
 */
export function pageCsp(nonce: string, dev = false): string {
  return serialise({
    "default-src": ["'self'"],
    // 'wasm-unsafe-eval': Argon2id runs in WebAssembly (hash-wasm). It doesn't allow eval.
    // Dev only: React and the dev overlay use eval and inline styles.
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'wasm-unsafe-eval'",
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", ...(dev ? ["'unsafe-inline'"] : [])],
    "connect-src": ["'self'"],
    "worker-src": ["'self'"],
    "img-src": ["'self'"],
    "font-src": ["'self'"],
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  });
}

/**
 * The policy for scripts and API replies. A worker is governed by its own script's response,
 * not by the page that started it, so without this the import worker could call any origin.
 * It may load its own chunks and nothing else: no `connect-src` at all.
 */
export const RESOURCE_CSP = serialise({
  "default-src": ["'none'"],
  "script-src": ["'self'"],
  "frame-ancestors": ["'none'"],
});

/**
 * The policy for the service worker (ADR-0131). It governs the worker itself, not the pages it
 * answers: it may fetch this origin and nothing else, and load no other script.
 */
export const SW_CSP = serialise({
  "default-src": ["'none'"],
  "connect-src": ["'self'"],
  "frame-ancestors": ["'none'"],
});

/** Sent on every response. Browsers ignore HSTS over plain HTTP, so localhost is unaffected. */
export const COMMON_HEADERS = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()",
  },
];
