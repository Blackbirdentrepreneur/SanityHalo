// Thin wrappers over chrome.storage.local. Everything Shield keeps lives here, on this device.
import { withDefaults } from "./settings";
import type { Blocklist, ManuscriptRecord, Settings, SiteVerdict, Stats, VerdictList } from "./types";

export const KEYS = {
  settings: "settings",
  manuscripts: "manuscripts", // ManuscriptRecord[]
  manuscriptHashes: (id: string) => `mshash:${id}`, // string[] of truncated hashes
  hashSalt: "hashSalt",
  verdicts: "verdictList", // VerdictList (reviewed list, downloaded whole)
  blocklist: "blocklist", // Blocklist
  autoVerdicts: "autoVerdicts", // Record<site, SiteVerdict>
  visited: "visitedSites", // Record<site, string> site -> changedAt seen (Pro change alerts)
  alerts: "policyAlerts", // PolicyAlert[]
  stats: "stats",
  noticesShown: "noticesShown", // Record<site, true> says-vs-does notice shown once
  listsUpdatedAt: "listsUpdatedAt",
  barShown: "pageBarShown", // Record<site, signature of the verdict the bar was shown for>
  barMuted: "pageBarMuted", // Record<site, true>
  sanitySession: "sanitySession", // the Sanity account session (background only)
  sanityStatus: "sanityStatus", // last known plan and XP, for Settings
  humanKey: "humanKey", // HumanKey: the Touch ID passkey's public key (Chrome)
} as const;

export interface PolicyAlert {
  site: string;
  name?: string;
  changedAt: string;
  flags: SiteVerdict["flags"];
  seen: boolean;
}

export async function get<T>(key: string): Promise<T | undefined> {
  const r = await chrome.storage.local.get(key);
  return r[key] as T | undefined;
}

export async function set(key: string, value: unknown): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export async function getSettings(): Promise<Settings> {
  return withDefaults(await get<Partial<Settings>>(KEYS.settings));
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await set(KEYS.settings, next);
  return next;
}

export async function getManuscripts(): Promise<ManuscriptRecord[]> {
  return (await get<ManuscriptRecord[]>(KEYS.manuscripts)) ?? [];
}

export async function getVerdictList(): Promise<VerdictList | undefined> {
  return get<VerdictList>(KEYS.verdicts);
}

export async function getBlocklist(): Promise<Blocklist | undefined> {
  return get<Blocklist>(KEYS.blocklist);
}

export async function getStats(): Promise<Stats> {
  return (await get<Stats>(KEYS.stats)) ?? { months: {} };
}

/** A random salt made once per install, mixed into manuscript hashes so they match nothing outside this device. */
export async function getHashSalt(): Promise<string> {
  let salt = await get<string>(KEYS.hashSalt);
  if (!salt) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    salt = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await set(KEYS.hashSalt, salt);
  }
  return salt;
}
