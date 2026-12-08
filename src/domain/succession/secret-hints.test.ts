import { describe, expect, it } from "vitest";
import { luhnValid, type SecretHintKind, secretHints } from "./secret-hints";

const kinds = (text: string): SecretHintKind[] =>
  secretHints(text).map((h) => h.kind);
const spans = (text: string) =>
  secretHints(text).map((h) => text.slice(h.start, h.end));

describe("secretHints: credentials", () => {
  it.each([
    "UPI PIN: 4821",
    "ATM pin is 0912",
    "MPIN 123456",
    "OTP - 774102",
    "CVV 123",
    "netbanking password is Tr0ub4dor&3",
    "pwd=hunter2.",
    "PIN number 2580",
  ])("flags %j", (text) => {
    expect(kinds(text)).toEqual(["credential"]);
  });

  it("covers the keyword through the value, not trailing punctuation", () => {
    expect(spans("Locker: password is hunter2.")).toEqual([
      "password is hunter2",
    ]);
  });

  it.each([
    "PIN code 400001 area",
    "my PIN is in the blue diary",
    "The password is with Ravi",
    "OTP comes to my phone",
    "Passwords are in the password manager, its master password is in the safe",
    "a safety pin",
  ])("leaves ordinary text alone: %j", (text) => {
    expect(secretHints(text)).toEqual([]);
  });
});

describe("secretHints: card numbers", () => {
  it.each([
    "4111111111111111",
    "card 4111 1111 1111 1111 in wallet",
    "5500-0000-0000-0004",
    "378282246310005",
  ])("flags the Luhn-valid number in %j", (text) => {
    expect(kinds(text)).toEqual(["card-number"]);
  });

  it("checks Luhn", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(luhnValid("4111111111111112")).toBe(false);
    expect(secretHints("4111 1111 1111 1112")).toEqual([]);
  });

  it("ignores numbers too short or too long", () => {
    expect(secretHints("Aadhaar ends 1234, account 000123456789")).toEqual([]);
    expect(secretHints("41111111111111111111")).toEqual([]);
  });

  it("covers the grouped number exactly", () => {
    expect(spans("card 4111 1111 1111 1111 in wallet")).toEqual([
      "4111 1111 1111 1111",
    ]);
  });
});

describe("secretHints: recovery words", () => {
  const six = "abandon ability able about above absent";

  it("flags six BIP-39 words in a row, numbered or not", () => {
    expect(spans(`words: ${six} xyz`)).toEqual([six]);
    expect(
      kinds("1. Abandon 2. ability 3. able 4. about 5. above 6. absent"),
    ).toEqual(["recovery-words"]);
  });

  it("needs six in a row", () => {
    expect(secretHints("abandon ability able about above")).toEqual([]);
    expect(secretHints("abandon ability able the about above absent")).toEqual(
      [],
    );
  });

  it("leaves ordinary prose alone", () => {
    expect(
      secretHints(
        "The recovery kit is in the steel box under the bed. Call Ravi about the house loan first.",
      ),
    ).toEqual([]);
  });
});

describe("secretHints", () => {
  it("reports several hints in order and never the text itself", () => {
    const text = "PIN: 4821. Card 4111111111111111.";
    const hints = secretHints(text);
    expect(hints.map((h) => h.kind)).toEqual(["credential", "card-number"]);
    for (const h of hints) {
      expect(Object.keys(h).sort()).toEqual(["end", "kind", "start"]);
      expect(JSON.stringify(h)).not.toContain("4821");
      expect(JSON.stringify(h)).not.toContain("4111");
    }
  });

  it("returns nothing for empty text", () => {
    expect(secretHints("")).toEqual([]);
  });
});
