import type { Finding } from "../shared/types";

const EMAIL_RE = /(?<![\w.+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,24}(?![\w-])/g;

export function findEmails(text: string): Finding[] {
  return [...text.matchAll(EMAIL_RE)].map((m) => ({
    type: "email" as const,
    start: m.index!,
    end: m.index! + m[0].length,
    value: m[0],
    confidence: "high" as const,
  }));
}

// Phone numbers: optional +country, optional (area), then digit groups split by space, dot or dash.
// Requires either a leading "+" or at least two separated groups, so plain long numbers
// (order ids, years, card numbers) don't match.
const PHONE_RE = /(?<![\w+])(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,4}\)[ .-]?)?\d{2,4}(?:[ .-]\d{2,5}){1,4}(?![\w])|(?<![\w+])\+\d{8,15}(?!\w)/g;
const DATE_LIKE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/;
const TIME_OR_VERSION = /^\d+\.\d+(\.\d+)*$/;

export function findPhones(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(PHONE_RE)) {
    const raw = m[0];
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    if (DATE_LIKE.test(raw) || TIME_OR_VERSION.test(raw)) continue;
    // Only dots and 3+ groups with no "+" and no () looks like an IP address or version.
    if (!raw.startsWith("+") && !raw.includes("(") && /^\d+(\.\d+){2,}$/.test(raw)) continue;
    out.push({ type: "phone", start: m.index!, end: m.index! + raw.length, value: raw, confidence: raw.startsWith("+") || raw.includes("(") ? "high" : "low" });
  }
  return out;
}

const STREET_TYPES =
  "street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|place|pl|way|terrace|ter|circle|cir|highway|hwy|parkway|pkwy|square|sq|crescent|close|grove|gardens|mews";
// US/UK-style street line: "1234 Elm Street", "221B Baker St", optional "Apt 4", optional ", City, ST 12345".
const STREET_RE = new RegExp(
  String.raw`\b\d{1,6}[A-Za-z]?\s+(?:[A-Z][\w'.-]*\s+){0,4}(?:${STREET_TYPES})\b\.?` +
    String.raw`(?:,?\s+(?:apt|apartment|suite|ste|unit|flat|#)\.?\s*[\w-]+)?` +
    String.raw`(?:,\s*[A-Z][A-Za-z .'-]{1,40}(?:,\s*[A-Z]{2})?(?:\s+\d{5}(?:-\d{4})?)?)?`,
  "gi",
);
const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s+\d[A-Z]{2}\b/g;
const US_CITY_STATE_ZIP_RE = /\b[A-Z][A-Za-z .'-]{1,30},\s*(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\s+\d{5}(?:-\d{4})?\b/g;

export function findAddresses(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(STREET_RE)) {
    // The street name must contain at least one capitalised word (cuts "3 big roads").
    if (!/\d[A-Za-z]?\s+[A-Z]/.test(m[0])) continue;
    out.push({ type: "address", start: m.index!, end: m.index! + m[0].length, value: m[0].trim(), confidence: "low" });
  }
  for (const re of [US_CITY_STATE_ZIP_RE, UK_POSTCODE_RE]) {
    for (const m of text.matchAll(re)) {
      out.push({ type: "address", start: m.index!, end: m.index! + m[0].length, value: m[0], confidence: "low" });
    }
  }
  return out;
}
