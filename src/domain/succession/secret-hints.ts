/**
 * Flags text in a succession packet that looks like a secret (ADR-0097 §5): the packet is a
 * map, not a key. Hints never block a save. A hint carries only its kind and where it sits in
 * the text, never the matched text, so nothing secret can reach an error message or a log.
 */
import { wordlist } from "@scure/bip39/wordlists/english.js";

export type SecretHintKind = "credential" | "card-number" | "recovery-words";

export interface SecretHint {
  kind: SecretHintKind;
  /** UTF-16 offsets into the text: `[start, end)`. */
  start: number;
  end: number;
}

/** Fewest BIP-39 words in a row that read as a recovery phrase. */
export const MIN_RECOVERY_WORDS = 6;

const KEYWORD = String.raw`\b(?:pass(?:word|code|wd)|pwd|m?pin|otp|cvv|cvc)\b`;
// "PIN: 1234", "PIN no. 1234", "password is hunter2". "PIN code 400001" stays clear: "code"
// is not a connector, and "is in the diary" has no value-shaped token.
const CONNECTOR = String.raw`(?:\s*(?:number|no\.?|#))?(?:\s*(?:[:=\-–]|\bis\b|\bwas\b))*\s*`;
const CREDENTIAL = new RegExp(`${KEYWORD}${CONNECTOR}(\\S+)`, "giu");
const TRAILING_PUNCT = /[.,;:!?)\]"'’]+$/u;
const SYMBOL = /[!@#$%^&*_+=~?<>|/\\]/u;

/** A token that reads as a value: digits (`1234`), or a password with a digit or symbol. */
function looksLikeValue(token: string): boolean {
  if (token.length < 3) return false;
  if (/^\d+$/u.test(token)) return token.length <= 12;
  return token.length >= 4 && (/\d/u.test(token) || SYMBOL.test(token));
}

function credentialHints(text: string): SecretHint[] {
  const out: SecretHint[] = [];
  for (const m of text.matchAll(CREDENTIAL)) {
    const token = m[1].replace(TRAILING_PUNCT, "");
    if (!looksLikeValue(token)) continue;
    const start = m.index;
    out.push({
      kind: "credential",
      start,
      end: start + m[0].length - (m[1].length - token.length),
    });
  }
  return out;
}

/** 13–19 digits, optionally grouped by single spaces or hyphens. */
const CARD = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/gu;

export function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function cardHints(text: string): SecretHint[] {
  const out: SecretHint[] = [];
  for (const m of text.matchAll(CARD)) {
    const digits = m[0].replace(/[ -]/gu, "");
    if (digits.length < 13 || digits.length > 19 || !luhnValid(digits))
      continue;
    out.push({
      kind: "card-number",
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return out;
}

const BIP39 = new Set(wordlist);
const WORD = /\p{L}+/gu;

/** Runs of `MIN_RECOVERY_WORDS`+ BIP-39 words in a row, whatever lies between them. */
function recoveryWordHints(text: string): SecretHint[] {
  const runs: { start: number; end: number; count: number }[] = [];
  let open = false;
  for (const m of text.matchAll(WORD)) {
    if (!BIP39.has(m[0].toLowerCase())) {
      open = false;
      continue;
    }
    const end = m.index + m[0].length;
    const last = runs.at(-1);
    if (open && last) {
      last.end = end;
      last.count++;
    } else runs.push({ start: m.index, end, count: 1 });
    open = true;
  }
  return runs
    .filter((r) => r.count >= MIN_RECOVERY_WORDS)
    .map(
      ({ start, end }): SecretHint => ({ kind: "recovery-words", start, end }),
    );
}

/** Every hint in `text`, in order of where it starts. */
export function secretHints(text: string): SecretHint[] {
  return [
    ...credentialHints(text),
    ...cardHints(text),
    ...recoveryWordHints(text),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
}
