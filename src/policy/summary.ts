// Plain-language summary of a verdict, shared by the popup, the settings page and the page bar.
import type { PolicyCategory, PolicyFlag, SiteVerdict } from "../shared/types";
import { levelsOf, type Level } from "./analyze";

export type Tone = "red" | "cream" | "green" | "grey";

export const FLAG_LABEL: Record<PolicyCategory, string> = {
  trains_ai: "Trains AI on your content",
  shares_ai: "Shares with AI companies",
  ai_features: "Uses AI features",
  opt_out: "Has an opt-out",
  mentions_ai: "Mentions AI",
};

export const FLAG_TONE: Record<PolicyCategory, Tone> = {
  trains_ai: "red",
  shares_ai: "red",
  ai_features: "cream",
  opt_out: "green",
  mentions_ai: "grey",
};

export const FLAG_ORDER: PolicyCategory[] = ["trains_ai", "shares_ai", "ai_features", "opt_out", "mentions_ai"];

/** "canva.com" -> "Canva", "mail.google.com" -> "Google". */
export function siteName(v: Pick<SiteVerdict, "site" | "name"> | undefined, site = ""): string {
  if (v?.name) return v.name;
  const host = (v?.site ?? site).replace(/^www\./, "");
  const parts = host.split(".");
  const core = parts.length > 2 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : parts[parts.length - 2] ?? host;
  return core ? core.charAt(0).toUpperCase() + core.slice(1) : host;
}

export function headline(v: SiteVerdict | undefined, site: string): string {
  const name = siteName(v, site);
  if (!v) return `Shield hasn't checked ${name}'s policy yet.`;
  switch (v.problem) {
    case "no_policy_found":
      return `Shield couldn't find ${name}'s privacy policy.`;
    case "not_english":
      return `${name}'s policy isn't in English, so it's not checked.`;
    case "js_only":
    case "fetch_failed":
      return `Shield couldn't read ${name}'s policy yet.`;
  }
  const top: Level = levelsOf(v)[0];
  switch (top) {
    case "trains_ai":
      return `${name} says it may train AI on what you make.`;
    case "shares_ai":
      return `${name} says it may share your data with AI companies.`;
    case "ai_features":
      return `${name} says it uses AI on your data.`;
    case "mentions_ai":
      return `${name} mentions AI, but not training on or sharing your data.`;
    default:
      return `No AI mention found in ${name}'s policy.`;
  }
}

export function chips(v: SiteVerdict | undefined): { label: string; tone: Tone }[] {
  if (!v || v.problem) return [];
  const present = FLAG_ORDER.filter((c) => v.flags.some((f) => f.category === c));
  if (!present.length) return [{ label: "No AI mention found", tone: "green" }];
  // "Mentions AI" only adds something when nothing stronger was found.
  const shown = present.length > 1 ? present.filter((c) => c !== "mentions_ai") : present;
  return shown.map((c) => ({ label: FLAG_LABEL[c], tone: FLAG_TONE[c] }));
}

/** Answers for the page bar: Trains AI / Shares / Opt-out. */
export function answers(v: SiteVerdict): { label: string; tone: Tone }[] {
  const has = (c: PolicyCategory) => v.flags.some((f) => f.category === c);
  return [
    has("trains_ai") ? { label: "Trains AI: yes", tone: "red" } : { label: "Trains AI: not mentioned", tone: "grey" },
    has("shares_ai") ? { label: "Shares with AI: yes", tone: "red" } : { label: "Shares: not mentioned", tone: "grey" },
    has("opt_out") ? { label: "Opt-out: yes", tone: "green" } : { label: "Opt-out: not found", tone: "grey" },
  ];
}

export function hasConcern(v: SiteVerdict | undefined): boolean {
  return !!v && !v.problem && v.flags.some((f) => f.category === "trains_ai" || f.category === "shares_ai");
}

export function sortedFlags(v: SiteVerdict | undefined): PolicyFlag[] {
  if (!v) return [];
  return v.flags.filter((f) => f.quote?.trim()).sort((a, b) => FLAG_ORDER.indexOf(a.category) - FLAG_ORDER.indexOf(b.category));
}

const HIGHLIGHT: Record<PolicyCategory, RegExp> = {
  trains_ai: /\b(?:train(?:s|ed|ing)?|fine-?tun\w*|improve|develop)\b[^.;:]{0,80}?\b(?:models?|AI|artificial intelligence|machine learning|algorithms?)\b/i,
  shares_ai: /\b(?:share[sd]?|sharing|disclose[sd]?|provide[sd]?|transfer(?:s|red)?)\b[^.;:]{0,80}?\b(?:OpenAI|Anthropic|Gemini|Mistral|Cohere|AI (?:providers?|partners?|companies|vendors?)|third[- ]party AI)\b/i,
  ai_features: /\b(?:artificial intelligence|machine learning|generative AI|AI[- ](?:powered|features?|tools?|models?|systems?)|large language models?|LLMs?|chatbots?|automated decision[- ]making)\b/i,
  opt_out: /\b(?:opt[- ]?out(?: of)?|turn (?:it |this )?off|disable|manage the use of your data(?: for training AI)?|object to|withdraw (?:your )?consent|choose whether)\b[^.;:]{0,40}/i,
  mentions_ai: /\b(?:artificial intelligence|machine learning|generative AI|AI|large language models?|LLMs?)\b/i,
};

export interface QuoteParts {
  before: string;
  mark: string;
  after: string;
  trimmed: boolean;
}

/** Split a clause around the words that earned the flag; long clauses are trimmed around them. */
export function quoteParts(f: PolicyFlag, full = false, max = 240): QuoteParts {
  const q = f.quote;
  const m = HIGHLIGHT[f.category].exec(q);
  if (!m) return full || q.length <= max ? { before: q, mark: "", after: "", trimmed: false } : { before: q.slice(0, max).replace(/\s\S*$/, "") + " …", mark: "", after: "", trimmed: true };
  let start = m.index;
  let end = m.index + m[0].length;
  if (full || q.length <= max) return { before: q.slice(0, start), mark: q.slice(start, end), after: q.slice(end), trimmed: false };
  const room = Math.max(40, Math.floor((max - (end - start)) / 2));
  let from = Math.max(0, start - room);
  let to = Math.min(q.length, end + room);
  if (from > 0) from = q.indexOf(" ", from) + 1 || from;
  if (to < q.length) to = q.lastIndexOf(" ", to) > end ? q.lastIndexOf(" ", to) : to;
  return {
    before: (from > 0 ? "… " : "") + q.slice(from, start),
    mark: q.slice(start, end),
    after: q.slice(end, to) + (to < q.length ? " …" : ""),
    trimmed: from > 0 || to < q.length,
  };
}

export function policyKindLabel(v: SiteVerdict, url: string): string {
  const k = v.policies.find((p) => p.url === url)?.kind;
  return k === "terms" ? "Terms" : k === "privacy" ? "Privacy policy" : k === "disclaimer" ? "Disclaimer" : "Policy";
}
