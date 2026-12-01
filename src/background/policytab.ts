// Backup for policies Shield can't read in the background (the policy only appears after the page's
// scripts run, or the site refuses a cookie-less fetch). Shield opens the policy in a background tab next
// to the one you're on, page-watch reads it as drawn, Shield closes the tab and tells you what it found.
// This is the same as you opening the policy yourself: the site sees an ordinary visit to its policy page.
import { get, set } from "../shared/storage";
import type { SiteVerdict } from "../shared/types";

const READ_TIMEOUT_MS = 20_000;
const MAX_PAGES = 3;
const RETRY_AFTER_MS = 7 * 86400_000;

interface Waiter {
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Tabs Shield opened to read a policy, so other handlers can ignore them. */
const readingTabs = new Map<number, Waiter>();
const sitesInProgress = new Set<string>();
const ATTEMPTS_KEY = "policyTabAttempts"; // site -> last attempt time, kept so a worker restart can't reopen tabs

export function isReadingTab(tabId: number | undefined): boolean {
  return tabId !== undefined && readingTabs.has(tabId);
}

/** Called by the renderedPolicy handler once a reading tab has reported its clauses. */
export function readingTabDone(tabId: number, ok: boolean): void {
  const w = readingTabs.get(tabId);
  if (!w) return;
  clearTimeout(w.timer);
  readingTabs.delete(tabId);
  w.resolve(ok);
}

export function needsTabRead(v: SiteVerdict | undefined): boolean {
  return !!v && !v.reviewed && (v.problem === "js_only" || v.problem === "fetch_failed") && v.policies.length > 0;
}

function waitForComplete(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    const on = (id: number, info: chrome.tabs.TabChangeInfo) => {
      if (id === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(on);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(on);
  });
}

async function readOne(url: string, origin: chrome.tabs.Tab): Promise<boolean> {
  const tab = await chrome.tabs.create({
    url,
    active: false,
    index: origin.index + 1,
    openerTabId: origin.id,
    windowId: origin.windowId,
  });
  if (tab.id === undefined) return false;
  const tabId = tab.id;
  await chrome.tabs.update(tabId, { muted: true }).catch(() => {});
  const done = new Promise<boolean>((resolve) => {
    readingTabs.set(tabId, { resolve, timer: setTimeout(() => readingTabDone(tabId, false), READ_TIMEOUT_MS) });
  });
  // Ask page-watch to read once the page has loaded (it retries while the policy is still drawing).
  void waitForComplete(tabId).then(() => chrome.tabs.sendMessage(tabId, { type: "readPolicyNow" }).catch(() => {}));
  const ok = await done;
  await chrome.tabs.remove(tabId).catch(() => {});
  return ok;
}

/**
 * Read a site's policy pages in background tabs, one at a time. Returns true if any page was read.
 * Runs at most once per site per week, and never for a tab Shield itself opened.
 */
export async function readPoliciesInTabs(site: string, originTabId: number, verdict: SiteVerdict): Promise<boolean> {
  if (sitesInProgress.has(site) || isReadingTab(originTabId)) return false;
  const attempts = (await get<Record<string, number>>(ATTEMPTS_KEY)) ?? {};
  if (Date.now() - (attempts[site] ?? 0) < RETRY_AFTER_MS) return false;
  const origin = await chrome.tabs.get(originTabId).catch(() => undefined);
  if (!origin) return false;
  sitesInProgress.add(site);
  attempts[site] = Date.now();
  // Keep the newest 500.
  await set(ATTEMPTS_KEY, Object.fromEntries(Object.entries(attempts).sort((a, b) => b[1] - a[1]).slice(0, 500)));
  try {
    const urls = [...verdict.policies].sort((a, b) => (a.kind === "privacy" ? -1 : b.kind === "privacy" ? 1 : 0)).map((p) => p.url);
    let any = false;
    for (const url of [...new Set(urls)].slice(0, MAX_PAGES)) {
      if (await readOne(url, origin)) any = true;
    }
    return any;
  } finally {
    sitesInProgress.delete(site);
  }
}

/** For the Check again button: let the user retry straight away. */
export async function forgetAttempt(site: string): Promise<void> {
  const attempts = (await get<Record<string, number>>(ATTEMPTS_KEY)) ?? {};
  delete attempts[site];
  await set(ATTEMPTS_KEY, attempts);
}
