import type { DataType, DetectorGroup, Finding } from "../shared/types";
import { GROUP_OF } from "../shared/types";
import { findCards, findIbans } from "./financial";
import { findAddresses, findEmails, findPhones } from "./personal";
import { findHighEntropy, findKeys, findPasswords } from "./secrets";

export interface ScanOptions {
  groups: Partial<Record<DetectorGroup, boolean>>;
  entropyCheck: boolean;
  customWords: string[];
}

export const PLACEHOLDER: Record<DataType, string> = {
  email: "[EMAIL]",
  phone: "[PHONE]",
  address: "[ADDRESS]",
  card: "[CARD]",
  iban: "[IBAN]",
  api_key: "[API_KEY]",
  secret: "[SECRET]",
  password: "[PASSWORD]",
  custom_word: "[REDACTED]",
  manuscript: "[MANUSCRIPT]",
};

export const LABEL: Record<DataType, string> = {
  email: "Email address",
  phone: "Phone number",
  address: "Postal address",
  card: "Card number",
  iban: "Bank account (IBAN)",
  api_key: "API key",
  secret: "Possible secret",
  password: "Password",
  custom_word: "Private word",
  manuscript: "Manuscript text",
};

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Lowercase, accents removed, so "José" matches "jose". */
function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function tokens(text: string): { word: string; start: number; end: number }[] {
  return [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ word: fold(m[0]), start: m.index!, end: m.index! + m[0].length }));
}

/**
 * A private phrase of several words matches in any order, with up to one extra word among them:
 * "Pepito Manos Largas" also catches "Pepito Largas Manos" and "Largas Manos, Pepito".
 */
function findPhraseAnyOrder(text: string, phrase: string, toks: ReturnType<typeof tokens>): Finding[] {
  const want = tokens(phrase).map((t) => t.word);
  const k = want.length;
  const out: Finding[] = [];
  let i = 0;
  while (i < toks.length) {
    let hit: { end: number; last: number } | undefined;
    for (const size of [k, k + 1]) {
      if (i + size > toks.length) break;
      const left = [...want];
      for (let j = i; j < i + size; j++) {
        const at = left.indexOf(toks[j].word);
        if (at >= 0) left.splice(at, 1);
      }
      // The window must start and end on one of the phrase's words.
      if (!left.length && want.includes(toks[i].word) && want.includes(toks[i + size - 1].word)) {
        hit = { end: toks[i + size - 1].end, last: i + size - 1 };
        break;
      }
    }
    if (hit) {
      out.push({ type: "custom_word", start: toks[i].start, end: hit.end, value: text.slice(toks[i].start, hit.end), confidence: "high", detail: phrase });
      i = hit.last + 1;
    } else i++;
  }
  return out;
}

export function findCustomWords(text: string, words: string[]): Finding[] {
  const out: Finding[] = [];
  let toks: ReturnType<typeof tokens> | undefined;
  for (const w of words) {
    const word = w.trim();
    if (!word) continue;
    if (tokens(word).length > 1) {
      toks ??= tokens(text);
      out.push(...findPhraseAnyOrder(text, word, toks));
      continue;
    }
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(word)}(?![\\p{L}\\p{N}])`, "giu");
    for (const m of text.matchAll(re)) {
      out.push({ type: "custom_word", start: m.index!, end: m.index! + m[0].length, value: m[0], confidence: "high", detail: word });
    }
  }
  return out;
}

/** Drop findings that overlap a stronger one: high confidence beats low, then longer beats shorter. */
export function resolveOverlaps(findings: Finding[]): Finding[] {
  const ranked = [...findings].sort(
    (a, b) =>
      (a.confidence === b.confidence ? 0 : a.confidence === "high" ? -1 : 1) ||
      b.end - b.start - (a.end - a.start) ||
      a.start - b.start,
  );
  const kept: Finding[] = [];
  for (const f of ranked) {
    if (!kept.some((k) => f.start < k.end && k.start < f.end)) kept.push(f);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/** Every rule-based check (all but manuscripts, which need hashing). Pure and synchronous. */
export function scanText(text: string, opts: ScanOptions): Finding[] {
  const on = (g: DetectorGroup) => opts.groups[g] !== false;
  const all: Finding[] = [];
  if (on("financial")) all.push(...findCards(text), ...findIbans(text));
  if (on("secrets")) {
    all.push(...findKeys(text), ...findPasswords(text));
    if (opts.entropyCheck) all.push(...findHighEntropy(text));
  }
  if (on("personal")) all.push(...findEmails(text), ...findPhones(text), ...findAddresses(text));
  if (on("custom") && opts.customWords.length) all.push(...findCustomWords(text, opts.customWords));
  return resolveOverlaps(all);
}

/** Replace each finding with its placeholder, right to left so indexes stay valid. */
export function redact(text: string, findings: Finding[]): string {
  let out = text;
  for (const f of [...resolveOverlaps(findings)].sort((a, b) => b.start - a.start)) {
    const ph = f.type === "manuscript" && f.detail ? `[MANUSCRIPT: ${f.detail}]` : PLACEHOLDER[f.type];
    out = out.slice(0, f.start) + ph + out.slice(f.end);
  }
  return out;
}

export function groupsOf(findings: Finding[]): DetectorGroup[] {
  return [...new Set(findings.map((f) => GROUP_OF[f.type]))];
}

/** A preview that shows what was found without repeating the whole value on screen. */
export function maskValue(f: Finding): string {
  const v = f.value.replace(/\s+/g, " ");
  if (f.type === "manuscript") return `“${v.length > 60 ? v.slice(0, 57) + "…" : v}”`;
  if (f.type === "custom_word") return v;
  if (f.type === "email") {
    const [user, domain] = v.split("@");
    return `${user.slice(0, 2)}•••@${domain}`;
  }
  if (f.type === "card" || f.type === "iban" || f.type === "phone") {
    const tail = v.replace(/\W/g, "").slice(-4);
    return `•••• ${tail}`;
  }
  if (f.type === "address") return v.length > 24 ? v.slice(0, 12) + "…" : v.slice(0, 6) + "…";
  if (v.length <= 8) return "•".repeat(v.length);
  return `${v.slice(0, 6)}…${v.slice(-2)}`;
}
