import type { DetectorGroup, Mode, Settings, SiteRule } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  mode: "warn",
  siteModes: {},
  siteRules: {},
  extraAiSites: [],
  groups: { personal: true, financial: true, secrets: true, manuscripts: true, custom: true },
  entropyCheck: true,
  manuscriptRedact: "whole",
  manuscriptAutoRedact: false,
  checkUploads: true,
  customWords: [],
  scriptBlocking: true,
  allowedServices: {},
  policyVerdicts: true,
  autoScan: true,
  openPolicyTabs: true,
  saysVsDoesNotice: true,
  changeAlerts: true,
  member: false,
  theme: "auto",
  pagePeek: "always",
  readingXp: true,
  humanCheck: false,
};

/** Settings from earlier versions that no longer exist. */
export const RETIRED_SETTINGS = ["pro", "pageBar"] as const;

/** Merge stored settings over defaults so new settings get sane values after an update. */
export function withDefaults(stored: Partial<Settings> | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
  // Only known groups: drops any that a later version removes.
  s.groups = { ...DEFAULT_SETTINGS.groups };
  for (const k of Object.keys(s.groups) as (keyof Settings["groups"])[]) if (typeof stored?.groups?.[k] === "boolean") s.groups[k] = stored.groups[k];
  // "pro" became "member" in 0.4.0.
  if (stored && !("member" in stored) && (stored as Record<string, unknown>).pro === true) s.member = true;
  // "pageBar" became "pagePeek" in 0.4.0: only "never" carries over, the rest get the new swan on every site.
  if (stored && !("pagePeek" in stored) && (stored as Record<string, unknown>).pageBar === "never") s.pagePeek = "never";
  for (const k of RETIRED_SETTINGS) delete (s as unknown as Record<string, unknown>)[k];
  return s;
}

/** Hostname without a leading "www.", lowercase. */
export function siteOf(hostOrUrl: string): string {
  let host = hostOrUrl;
  try {
    if (hostOrUrl.includes("://")) host = new URL(hostOrUrl).hostname;
  } catch {
    /* keep as is */
  }
  host = host.toLowerCase().replace(/\.$/, "");
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** Look up a per-site value by exact host, then by each parent domain (a.b.c.com -> b.c.com -> c.com). */
export function lookupSite<T>(map: Record<string, T>, site: string): T | undefined {
  const parts = site.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts.slice(i).join(".");
    if (key in map) return map[key];
  }
  return undefined;
}

export function effectiveRule(s: Settings, site: string): SiteRule {
  return lookupSite(s.siteRules, site) ?? {};
}

export function modeFor(s: Settings, site: string): Mode {
  return lookupSite(s.siteModes, site) ?? s.mode;
}

export function groupEnabled(s: Settings, group: DetectorGroup, site: string): boolean {
  if (!s.groups[group]) return false;
  const rule = effectiveRule(s, site);
  return !rule.skipGroups?.includes(group);
}

export function activeCustomWords(s: Settings): string[] {
  return s.groups.custom ? s.customWords.filter((w) => w.trim().length > 0) : [];
}

// Two-label public suffixes common enough to matter (a full public suffix list is overkill here).
const SECOND_LEVEL = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk", "com.au", "net.au", "org.au", "edu.au", "gov.au",
  "co.nz", "org.nz", "co.jp", "ne.jp", "or.jp", "co.kr", "or.kr", "com.br", "com.mx", "com.ar", "com.co", "com.ve",
  "com.pe", "com.cn", "com.hk", "com.tw", "com.sg", "com.my", "co.in", "co.id", "co.za", "co.il", "com.tr", "com.ua",
  "com.pl", "co.th", "com.ph", "com.vn", "com.eg", "com.sa", "github.io", "netlify.app", "vercel.app", "pages.dev",
  "herokuapp.com", "blogspot.com", "wordpress.com", "substack.com", "medium.com",
]);

/** The domain that owns a host: "news.bbc.co.uk" -> "bbc.co.uk", "mail.google.com" -> "google.com". */
/**
 * True when a policy link belongs to the same company as the site: the same domain (legal.twitch.tv on
 * twitch.tv), or a sister domain with the same name (legal.twitch.com on twitch.tv).
 */
export function sameOwner(host: string, site: string): boolean {
  const a = ownerDomain(host);
  const b = ownerDomain(site);
  if (a === b) return true;
  const brand = (d: string) => d.split(".")[0];
  return brand(a).length >= 3 && brand(a) === brand(b);
}

export function ownerDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  const last2 = parts.slice(-2).join(".");
  return SECOND_LEVEL.has(last2) ? parts.slice(-3).join(".") : last2;
}
