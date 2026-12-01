import type { Finding } from "../shared/types";

/** Luhn checksum over a string of digits. */
export function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return digits.length > 0 && sum % 10 === 0;
}

/** Card networks by prefix and allowed lengths. Cuts false alarms from random Luhn-valid numbers. */
const NETWORKS: { name: string; test: (d: string) => boolean; lengths: number[] }[] = [
  { name: "Visa", test: (d) => d.startsWith("4"), lengths: [13, 16, 19] },
  {
    name: "Mastercard",
    test: (d) => {
      const p2 = +d.slice(0, 2);
      const p4 = +d.slice(0, 4);
      return (p2 >= 51 && p2 <= 55) || (p4 >= 2221 && p4 <= 2720);
    },
    lengths: [16],
  },
  { name: "American Express", test: (d) => /^3[47]/.test(d), lengths: [15] },
  { name: "Discover", test: (d) => /^(6011|65|64[4-9])/.test(d), lengths: [16, 19] },
  { name: "JCB", test: (d) => /^35(2[89]|[3-8])/.test(d), lengths: [16, 19] },
  { name: "Diners Club", test: (d) => /^3(0[0-5]|[689])/.test(d), lengths: [14, 16, 19] },
  { name: "UnionPay", test: (d) => d.startsWith("62"), lengths: [16, 17, 18, 19] },
  { name: "Maestro", test: (d) => /^(5018|5020|5038|6304|6759|676[1-3])/.test(d), lengths: [12, 13, 14, 15, 16, 17, 18, 19] },
];

export function cardNetwork(digits: string): string | undefined {
  return NETWORKS.find((n) => n.test(digits) && n.lengths.includes(digits.length))?.name;
}

// 12-19 digits, optionally grouped by single spaces or dashes; not glued to other digits.
const CARD_RE = /(?<![\d-])(?:\d[ -]?){11,18}\d(?![\d-])/g;

export function findCards(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(CARD_RE)) {
    const raw = m[0];
    const digits = raw.replace(/[ -]/g, "");
    if (digits.length < 12 || digits.length > 19) continue;
    // Mixed separators ("1234-5678 9012") are unlikely to be a typed card.
    if (/ /.test(raw) && /-/.test(raw)) continue;
    const network = cardNetwork(digits);
    if (!network || !luhnValid(digits)) continue;
    out.push({ type: "card", start: m.index!, end: m.index! + raw.length, value: raw, confidence: "high", detail: network });
  }
  return out;
}

/** IBAN lengths by country (ISO 13616 registry, main countries). */
const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22,
  CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22,
  GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30,
  KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31,
  MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SC: 31, SE: 24,
  SI: 19, SK: 24, SM: 27, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

/** ISO 7064 mod-97-10 check used by IBANs. */
export function ibanValid(iban: string): boolean {
  const s = iban.replace(/\s+/g, "").toUpperCase();
  const len = IBAN_LENGTHS[s.slice(0, 2)];
  if (!len || s.length !== len || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const v = ch >= "A" ? (ch.charCodeAt(0) - 55).toString() : ch;
    for (const digit of v) rem = (rem * 10 + (digit.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

// Country code + check digits + BBAN, either compact or in groups of four separated by single spaces.
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/gi;

export function findIbans(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(IBAN_RE)) {
    // The regex may over-run into the next word; trim trailing groups until valid.
    let raw = m[0];
    while (raw.length >= 15 && !ibanValid(raw)) {
      const cut = raw.lastIndexOf(" ");
      if (cut < 0) break;
      raw = raw.slice(0, cut);
    }
    if (!ibanValid(raw)) continue;
    out.push({ type: "iban", start: m.index!, end: m.index! + raw.length, value: raw, confidence: "high", detail: raw.slice(0, 2).toUpperCase() });
  }
  return out;
}
