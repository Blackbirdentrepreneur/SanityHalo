import { describe, expect, test } from "bun:test";
import { cardNetwork, findCards, findIbans, ibanValid, luhnValid } from "../src/detect/financial";
import { findAddresses, findEmails, findPhones } from "../src/detect/personal";
import { findHighEntropy, findKeys, findPasswords } from "../src/detect/secrets";
import { findCustomWords, maskValue, redact, scanText } from "../src/detect";

const ALL = { groups: {}, entropyCheck: true, customWords: [] };

describe("cards", () => {
  test("Luhn", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(luhnValid("4111111111111112")).toBe(false);
  });
  test("finds grouped and plain card numbers with a known network", () => {
    const f = findCards("pay with 4111 1111 1111 1111 or 5555-5555-5555-4444 or 378282246310005 thanks");
    expect(f.map((x) => x.detail)).toEqual(["Visa", "Mastercard", "American Express"]);
  });
  test("ignores Luhn-valid numbers with no card network and order ids", () => {
    expect(findCards("order 1234567812345670 shipped")).toHaveLength(0); // valid Luhn, prefix 1
    expect(cardNetwork("4111111111111")).toBe("Visa");
  });
});

describe("IBAN", () => {
  test("mod-97", () => {
    expect(ibanValid("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(ibanValid("GB82 WEST 1234 5698 7654 33")).toBe(false);
    expect(ibanValid("DE89370400440532013000")).toBe(true);
  });
  test("finds spaced and compact IBANs in prose", () => {
    const f = findIbans("Send it to GB82 WEST 1234 5698 7654 32 please, or DE89370400440532013000.");
    expect(f.map((x) => x.value)).toEqual(["GB82 WEST 1234 5698 7654 32", "DE89370400440532013000"]);
  });
});

describe("personal data", () => {
  test("emails", () => {
    expect(findEmails("write to jane.doe+books@example.co.uk today").map((f) => f.value)).toEqual(["jane.doe+books@example.co.uk"]);
  });
  test("phones but not dates, versions or years", () => {
    const f = findPhones("Call +1 415-555-0132 or (212) 555 0199. Version 1.2.3, date 2026-11-24, year 2026.");
    expect(f.map((x) => x.value)).toEqual(["+1 415-555-0132", "(212) 555 0199"]);
  });
  test("addresses", () => {
    const f = findAddresses("I live at 1234 Elm Street, Apt 5, Springfield, IL 62704 and my sister at 221B Baker St.");
    expect(f.length).toBeGreaterThanOrEqual(2);
    expect(f.some((x) => x.value.startsWith("1234 Elm Street"))).toBe(true);
  });
});

describe("secrets", () => {
  test("known key formats", () => {
    const text = [
      "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD",
      "AKIAIOSFODNN7EXAMPLE",
      "ghp_" + "a".repeat(18) + "B".repeat(18),
      "sk_live_" + "4eC39HqLyjWDarjtT1zdp7dc",
      "AIza" + "SyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----",
    ].join("\n");
    expect(findKeys(text).map((f) => f.detail)).toEqual([
      "OpenAI key",
      "AWS access key",
      "GitHub token",
      "Stripe secret key",
      "Google API key",
      "Private key",
    ]);
  });
  test("passwords after a label, not prose", () => {
    expect(findPasswords("my password is Tr0ub4dor&3 ok").map((f) => f.value)).toEqual(["Tr0ub4dor&3"]);
    expect(findPasswords("the password is required")).toHaveLength(0);
  });
  test("entropy flags random tokens, not hashes, uuids or urls", () => {
    expect(findHighEntropy("token: Xk9pQ2mZr7Lw4Nv8Tb3Yc6Hd1Jf5Gs0A")).toHaveLength(1);
    expect(findHighEntropy("commit 3f786850e387550fdab836ed7e6dc881de23001b")).toHaveLength(0);
    expect(findHighEntropy("id 123e4567-e89b-12d3-a456-426614174000")).toHaveLength(0);
    expect(findHighEntropy("see https://example.com/a/Xk9pQ2mZr7Lw4Nv8Tb3Yc6Hd1Jf5Gs0A")).toHaveLength(0);
  });
});

describe("scan + redact", () => {
  test("prose with no sensitive data has no findings", () => {
    const prose =
      "The rain came down over the harbour for the third night in a row, and Mara counted the boats from her window. " +
      "Chapter 12 begins in 1998, when the lighthouse keeper (aged 64) wrote to the council about version 2.1 of the plan.";
    expect(scanText(prose, ALL)).toHaveLength(0);
  });
  test("redacts with placeholders and keeps the rest", () => {
    const t = "Email me at a.b@example.com, card 4111 1111 1111 1111.";
    const f = scanText(t, ALL);
    expect(redact(t, f)).toBe("Email me at [EMAIL], card [CARD].");
  });
  test("custom words are whole-word and case-insensitive", () => {
    const f = findCustomWords("Luminary met luminaryx and LUMINARY.", ["Luminary"]);
    expect(f.map((x) => x.value)).toEqual(["Luminary", "LUMINARY"]);
  });
  test("disabled groups are skipped", () => {
    expect(scanText("a@b.co", { ...ALL, groups: { personal: false } })).toHaveLength(0);
  });
  test("masks values for display", () => {
    const [f] = scanText("4111 1111 1111 1111", ALL);
    expect(maskValue(f)).toBe("•••• 1111");
  });
});

describe("private words: phrases in any order", () => {
  const words = ["Pepito Manos Largas"];
  test("exact order", () => expect(findCustomWords("call Pepito Manos Largas now", words)).toHaveLength(1));
  test("words swapped", () => {
    const f = findCustomWords("call Pepito Largas Manos now", words);
    expect(f).toHaveLength(1);
    expect(f[0].value).toBe("Pepito Largas Manos");
  });
  test("reversed, with punctuation and different case", () => expect(findCustomWords("largas manos, PEPITO", words)).toHaveLength(1));
  test("one extra word among them", () => expect(findCustomWords("Pepito el Manos Largas", words)).toHaveLength(1));
  test("accents don't matter", () => expect(findCustomWords("José Pérez", ["Perez Jose"])).toHaveLength(1));
  test("words far apart don't count", () => expect(findCustomWords("Pepito went home. Later, Manos and Largas", words)).toHaveLength(0));
  test("only some of the words don't count", () => expect(findCustomWords("Pepito Manos", words)).toHaveLength(0));
  test("redacting covers the whole phrase", () => {
    const text = "ask Largas Manos Pepito";
    expect(redact(text, findCustomWords(text, words))).toBe("ask [REDACTED]");
  });
});
