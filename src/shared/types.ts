// Shared types for every part of Sanity Shield.

export type Mode = "warn" | "block" | "redact";

export type DataType =
  | "email"
  | "phone"
  | "address"
  | "card"
  | "iban"
  | "api_key"
  | "secret"
  | "password"
  | "custom_word"
  | "manuscript";

/** Detector groups, as the user sees them in settings. */
export type DetectorGroup = "personal" | "financial" | "secrets" | "manuscripts" | "custom";

export const GROUP_OF: Record<DataType, DetectorGroup> = {
  email: "personal",
  phone: "personal",
  address: "personal",
  card: "financial",
  iban: "financial",
  api_key: "secrets",
  secret: "secrets",
  password: "secrets",
  custom_word: "custom",
  manuscript: "manuscripts",
};

export interface Finding {
  type: DataType;
  /** Character range in the scanned text. */
  start: number;
  end: number;
  value: string;
  /** "high" = format + checksum or known key prefix; "low" = heuristic (e.g. random-looking string). */
  confidence: "high" | "low";
  /** Extra detail shown to the user, e.g. "OpenAI key". */
  detail?: string;
}

export interface SiteRule {
  /** Data groups not checked on this site. */
  skipGroups?: DetectorGroup[];
  /** Turn Shield's typing checks off on this site entirely. */
  off?: boolean;
}

export interface Settings {
  mode: Mode;
  /** Per-site mode override (Free). Key: hostname without www. */
  siteModes: Record<string, Mode>;
  /** Custom per-site rules. */
  siteRules: Record<string, SiteRule>;
  /** Extra AI sites to protect besides the launch list. */
  extraAiSites: string[];
  groups: Record<DetectorGroup, boolean>;
  /** Flag random-looking strings that might be secrets (lower confidence). */
  entropyCheck: boolean;
  /** Manuscripts: what Redact removes. */
  manuscriptRedact: "whole" | "passages";
  /** Manuscripts default to warn/block. Only auto-redact them when the user turns this on. */
  manuscriptAutoRedact: boolean;
  /** Check files attached on AI sites (documents, spreadsheets, PDFs, text and code files). */
  checkUploads: boolean;
  customWords: string[];
  scriptBlocking: boolean;
  /** Script services the user allowed on a site. Key: site host; value: service ids, or ["*"] for all. */
  allowedServices: Record<string, string[]>;
  policyVerdicts: boolean;
  autoScan: boolean;
  /** Backup for policies that only appear in the browser: read them in a background tab for a few seconds. */
  openPolicyTabs: boolean;
  saysVsDoesNotice: boolean;
  changeAlerts: boolean;
  /**
   * Sanity Pro: the human-reviewed policy list and policy change alerts. Set only by the background worker
   * from the signed-in Sanity account's plan (background/licence.ts). Everything on the device is free.
   */
  member: boolean;
  /** Kept so older saved settings load; Shield has one dark theme. */
  theme: "auto" | "light" | "dark";
  /**
   * The swan at the top right when you open a site: on every site (dots while reading, then a check or a
   * cross, then the compact summary), only on sites whose policy involves AI, or never.
   */
  pagePeek: "always" | "ai" | "never";
  /**
   * Ask for Touch ID (or the Mac password) before anything that lowers protection: Send anyway, turning
   * checks off, removing private words, showing them. Stops an AI agent at the keyboard from doing it.
   */
  humanCheck: boolean;
  /** On Sanity's blog, show the reading XP an article earns (needs the Sanity account signed in). */
  readingXp: boolean;
}

export interface ManuscriptRecord {
  id: string;
  name: string;
  createdAt: string;
  wordCount: number;
  chunkCount: number;
}

/** Policy verdict levels, most serious first. */
export type PolicyCategory = "trains_ai" | "shares_ai" | "ai_features" | "opt_out" | "mentions_ai";

export interface PolicyFlag {
  category: PolicyCategory;
  /** Exact clause from the policy. A flag is never shown without one. */
  quote: string;
  /** Policy page the quote came from. */
  url: string;
  /** Link found inside the clause (used for opt-out links). */
  link?: string;
  /** True when this clause appeared in the latest policy change. */
  isNew?: boolean;
}

export interface SiteVerdict {
  site: string;
  name?: string;
  reviewed: boolean;
  checkedAt: string;
  /** When the policy text last changed (reviewed list only). */
  changedAt?: string;
  policies: { kind: "privacy" | "terms" | "disclaimer" | "other"; url: string }[];
  flags: PolicyFlag[];
  optOutUrl?: string;
  /** Why no verdict could be made, if so. */
  problem?: "no_policy_found" | "not_english" | "js_only" | "fetch_failed";
}

export interface VerdictList {
  version: number;
  generatedAt: string;
  sites: Record<string, SiteVerdict>;
}

export type ServiceCategory = "ai_chat" | "session_replay";

export interface BlockedService {
  id: string;
  name: string;
  category: ServiceCategory;
  domains: string[];
}

export interface Blocklist {
  version: number;
  generatedAt: string;
  services: BlockedService[];
}

/** What the page-watch content script saw on one tab. */
export interface PageReport {
  site: string;
  services: { id: string; name: string; category: ServiceCategory; blocked: boolean }[];
}

export interface Stats {
  /** "YYYY-MM" -> counts per data group. Kept on this device only. */
  months: Record<string, Partial<Record<DetectorGroup, number>>>;
}
