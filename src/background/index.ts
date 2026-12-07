// Background service worker. Network traffic is limited to:
//   1. the blocklist and the reviewed verdict list (both free, downloaded whole, daily),
//   2. the Sanity account check (licence.ts), for reading XP only,
//   3. auto-scan fetches of a site's own policy pages.
// It never receives typed text: content scripts only send counts, site names and policy links.
import { aiMatchPatterns, siteForHost } from "../content/ai-sites";
import { ALL_SITES, hasAllSites } from "../shared/access";
import { levelsOf, policySilentOnAi } from "../policy/analyze";
import { answers, siteName } from "../policy/summary";
import type { Message, TabState } from "../shared/messages";
import { lookupSite, siteOf } from "../shared/settings";
import { KEYS, get, getBlocklist, getSettings, getStats, getVerdictList, set, updateSettings, type PolicyAlert } from "../shared/storage";
import type { PageReport, Settings, SiteVerdict, VerdictList } from "../shared/types";
import { LIST_REFRESH_MINUTES, POLICY_ALERTS_ENABLED } from "../shared/config";
import { autoScan, forgetAutoVerdict, getAutoVerdicts, isFresh, mergeRendered } from "./autoscan";
import { forgetAttempt, isReadingTab, needsTabRead, readingTabDone, readPoliciesInTabs } from "./policytab";
import { applyRules } from "./blocking";
import { ensureLists, refreshLists } from "./lists";
import { recordError } from "../shared/diagnostics";
import { accountStatus, checkAccount, signIn, signOut } from "./licence";
import { xpArticle, xpClaim } from "./xp";
import { answer as humanAnswer, cancel as humanCancel, challengeFor, humanCheck } from "./human";
import { weakens } from "../shared/human";

self.addEventListener("error", (e) => void recordError("background", (e as ErrorEvent).error ?? (e as ErrorEvent).message));
self.addEventListener("unhandledrejection", (e) => void recordError("background", (e as PromiseRejectionEvent).reason));

// ------------------------------------------------------------ per-tab state (survives worker restarts)

async function tabState(tabId: number): Promise<TabState> {
  const r = await chrome.storage.session.get(`tab:${tabId}`);
  return (r[`tab:${tabId}`] as TabState) ?? {};
}

async function saveTabState(tabId: number, st: TabState): Promise<void> {
  await chrome.storage.session.set({ [`tab:${tabId}`]: st });
}

chrome.tabs.onRemoved.addListener((tabId) => void chrome.storage.session.remove(`tab:${tabId}`));

// ------------------------------------------------------------ verdicts

/** The human-reviewed list: free for everyone. Sites not on it get the automatic, on-device check. */
async function reviewedList(): Promise<VerdictList | undefined> {
  return getVerdictList();
}

export async function verdictFor(site: string): Promise<SiteVerdict | undefined> {
  const list = await reviewedList();
  const reviewed = list ? lookupSite(list.sites, site) : undefined;
  if (reviewed) return { ...reviewed, reviewed: true };
  return lookupSite(await getAutoVerdicts(), site);
}

async function updateBadge(tabId: number, st: TabState): Promise<void> {
  if (xpBadges.get(tabId)) return; // the reading-XP badge is showing
  const blocked = st.report?.services.filter((s) => s.blocked).length ?? 0;
  const text = st.mismatch ? "!" : blocked ? String(blocked) : "";
  await chrome.action.setBadgeBackgroundColor({ tabId, color: st.mismatch ? "#B8860B" : "#943B1F" }).catch(() => {});
  await chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  const levels = levelsOf(st.verdict);
  const title = ["Halo", blocked ? `${blocked} AI/recording service${blocked > 1 ? "s" : ""} blocked` : "", st.verdict && levels[0] !== "unknown" ? `Policy: ${levels[0].replace("_", " ")}` : ""]
    .filter(Boolean)
    .join(" · ");
  await chrome.action.setTitle({ tabId, title }).catch(() => {});
}

async function evaluateTab(tabId: number, st: TabState, settings: Settings, allowBar = true): Promise<TabState> {
  const chats = st.report?.services.filter((s) => s.category === "ai_chat") ?? [];
  let barShown = false;
  if (settings.policyVerdicts && chats.length && policySilentOnAi(st.verdict)) {
    st.mismatch = { services: chats.map((s) => s.name) };
    const site = st.report!.site;
    const shown = (await get<Record<string, boolean>>(KEYS.noticesShown)) ?? {};
    // The swan covers this when it shows; the separate notice is for widgets that load after it, or when the swan is off.
    const swanCovers = settings.pagePeek !== "never" && st.peek !== site;
    if (allowBar && settings.saysVsDoesNotice && !shown[site] && !swanCovers) {
      shown[site] = true;
      barShown = true;
      await set(KEYS.noticesShown, shown);
      chrome.tabs.sendMessage(tabId, { type: "saysVsDoes", services: st.mismatch.services, blocked: chats.every((c) => c.blocked) }).catch(() => {});
    }
  } else delete st.mismatch;
  await saveTabState(tabId, st);
  await updateBadge(tabId, st);
  void barShown;
  return st;
}

// ------------------------------------------------------------ the swan: reading, then the answer

/** Sites where the swan never shows: the AI chat sites, where Halo's typing protection is already on. */
function isAiChatSite(url: string | undefined): boolean {
  try {
    const u = new URL(url ?? "");
    return !!siteForHost(u.hostname, u.pathname);
  } catch {
    return false;
  }
}

async function swanAllowed(tabId: number, site: string, settings: Settings, url?: string): Promise<boolean> {
  if (!settings.policyVerdicts || settings.pagePeek === "never" || isAiChatSite(url)) return false;
  const muted = (await get<Record<string, boolean>>(KEYS.barMuted)) ?? {};
  if (muted[site]) return false;
  return (await tabState(tabId)).peek !== site;
}

/** On "every site": show the swan with jumping dots as soon as the policy check starts. */
async function startSwan(tabId: number, site: string, settings: Settings, url?: string): Promise<boolean> {
  if (settings.pagePeek !== "always" || !(await swanAllowed(tabId, site, settings, url))) return false;
  chrome.tabs.sendMessage(tabId, { type: "peek", state: "loading" }).catch(() => {});
  return true;
}

/** AI found: the policy trains on, shares with or uses AI, or the page loads an AI chat widget. */
function swanTone(st: TabState): "red" | "green" | "grey" {
  const v = st.verdict;
  const widgets = st.report?.services.some((s) => s.category === "ai_chat");
  if (widgets) return "red";
  if (!v || v.problem) return "grey";
  return v.flags.some((f) => f.category === "trains_ai" || f.category === "shares_ai" || f.category === "ai_features") ? "red" : "green";
}

/** The answer: a check, a cross or a "?", then the compact summary. */
async function finishSwan(tabId: number, settings: Settings, started: boolean, url?: string): Promise<void> {
  const st = await tabState(tabId);
  const site = st.report?.site ?? st.verdict?.site;
  if (!site) return;
  const tone = swanTone(st);
  if (!started) {
    if (settings.pagePeek !== "ai" || tone !== "red" || !(await swanAllowed(tabId, site, settings, url))) return;
  }
  st.peek = site;
  await saveTabState(tabId, st);
  const v = st.verdict;
  const name = siteName(v, site);
  const chats = st.report?.services.filter((s) => s.category === "ai_chat").map((s) => s.name) ?? [];
  const chips = v && !v.problem ? answers(v) : [];
  if (v && !v.problem && v.flags.some((f) => f.category === "ai_features")) chips.splice(2, 0, { label: "Uses AI features", tone: "red" });
  const blocked = st.report?.services.filter((s) => s.category === "ai_chat").every((s) => s.blocked);
  const text = chats.length
    ? `This page loads ${chats.join(" and ")}, an AI chat widget that can read what you type.${blocked ? " Halo blocked it." : ""}`
    : tone === "grey"
      ? v?.problem === "not_english"
        ? "This policy isn't in English, so Halo can't check it."
        : "Halo couldn't find or read this site's policy. Open it from the site's footer and Halo will read it."
      : undefined;
  if (chats.length) {
    const shown = (await get<Record<string, boolean>>(KEYS.noticesShown)) ?? {};
    shown[site] = true;
    await set(KEYS.noticesShown, shown);
  }
  const title = tone === "red" ? `AI found on ${name}` : tone === "green" ? `No AI found in ${name}'s policy` : `Couldn't check ${name}`;
  chrome.tabs.sendMessage(tabId, { type: "peek", state: "done", tone, site, name, title, chips, text }).catch(() => {});
}

// ------------------------------------------------------------ members: visited list + policy change alerts

async function recordVisit(site: string, settings: Settings): Promise<void> {
  if (!POLICY_ALERTS_ENABLED || !settings.member || !settings.changeAlerts) return;
  const list = await reviewedList();
  if (!list) return;
  const key = Object.keys(list.sites).find((k) => site === k || site.endsWith("." + k));
  if (!key) return;
  const visited = (await get<Record<string, string>>(KEYS.visited)) ?? {};
  if (!(key in visited)) {
    visited[key] = list.sites[key].changedAt ?? list.sites[key].checkedAt;
    await set(KEYS.visited, visited);
  }
}

export async function checkPolicyChanges(next: VerdictList): Promise<PolicyAlert[]> {
  const settings = await getSettings();
  if (!POLICY_ALERTS_ENABLED || !settings.member || !settings.changeAlerts) return [];
  const visited = (await get<Record<string, string>>(KEYS.visited)) ?? {};
  const alerts = (await get<PolicyAlert[]>(KEYS.alerts)) ?? [];
  const fresh: PolicyAlert[] = [];
  for (const [site, seen] of Object.entries(visited)) {
    const v = next.sites[site];
    const changed = v?.changedAt;
    if (!v || !changed || changed <= seen) continue;
    fresh.push({ site, name: v.name, changedAt: changed, flags: v.flags.filter((f) => f.isNew), seen: false });
    visited[site] = changed;
  }
  if (fresh.length) {
    await set(KEYS.visited, visited);
    await set(KEYS.alerts, [...fresh, ...alerts].slice(0, 100));
    for (const a of fresh) {
      chrome.notifications
        ?.create(`policy:${a.site}:${a.changedAt}`, {
          type: "basic",
          iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
          title: `${a.name ?? a.site} changed its policy`,
          message: a.flags.length ? `New AI clause: “${a.flags[0].quote.slice(0, 140)}”` : "Open Halo to see what changed.",
          priority: 1,
        })
        ?.catch(() => {});
    }
  }
  return fresh;
}

chrome.notifications?.onClicked.addListener((id) => {
  if (id.startsWith("policy:")) void chrome.tabs.create({ url: chrome.runtime.getURL("options.html#alerts") });
});

// ------------------------------------------------------------ extra AI sites get the guard too

async function syncExtraSites(settings: Settings): Promise<void> {
  const id = "ai-guard-extra";
  const known = new Set(aiMatchPatterns());
  const matches = settings.extraAiSites.flatMap((s) => [`https://${s}/*`, `https://*.${s}/*`]).filter((m) => !known.has(m));
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id, id + "-bridge"] }).catch(() => []);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing.map((x) => x.id) }).catch(() => {});
  if (matches.length) {
    await chrome.scripting
      .registerContentScripts([
        { id: id + "-bridge", matches, js: ["content/picker-bridge.js"], runAt: "document_start", allFrames: false, persistAcrossSessions: true, world: "MAIN" },
        { id, matches, js: ["content/ai-guard.js"], runAt: "document_start", allFrames: false, persistAcrossSessions: true },
      ])
      .catch((e) => console.warn("[Sanity Halo] could not register extra AI sites", e));
  }
}

// ------------------------------------------------------------ every site: opt-in

// page-watch is declared for the AI chat sites. Once the person allows all sites it's registered for
// every site too; if they take that back, it's unregistered.
async function syncPageWatch(): Promise<void> {
  const id = "page-watch-all";
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] }).catch(() => []);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
  if (!(await hasAllSites())) return;
  await chrome.scripting
    .registerContentScripts([
      { id, matches: ALL_SITES, excludeMatches: aiMatchPatterns(), js: ["content/page-watch.js"], runAt: "document_idle", allFrames: false, persistAcrossSessions: true },
    ])
    .catch((e) => console.warn("[Sanity Halo] could not register page-watch", e));
}

chrome.permissions.onAdded.addListener(async (p) => {
  if (!p.origins?.length) return;
  await syncPageWatch();
  if (!(await hasAllSites())) return;
  // Start on the tabs that are already open, so the person sees it work without reloading.
  const tabs = await chrome.tabs.query({ url: ALL_SITES }).catch(() => []);
  for (const t of tabs) {
    if (t.id === undefined || !t.url) continue;
    try {
      const u = new URL(t.url);
      if (siteForHost(u.hostname, u.pathname)) continue; // already running there
    } catch {
      continue;
    }
    void chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content/page-watch.js"] }).catch(() => {});
  }
});
chrome.permissions.onRemoved.addListener(() => void syncPageWatch());

// ------------------------------------------------------------ stats (this device only)

async function countCatch(groups: string[]): Promise<void> {
  const stats = await getStats();
  const month = new Date().toISOString().slice(0, 7);
  const m = (stats.months[month] ??= {});
  for (const g of groups) m[g as keyof typeof m] = (m[g as keyof typeof m] ?? 0) + 1;
  // Keep 13 months.
  stats.months = Object.fromEntries(Object.entries(stats.months).sort().slice(-13));
  await set(KEYS.stats, stats);
}

// ------------------------------------------------------------ lifecycle

async function refreshAll(): Promise<void> {
  // The Sanity account is only for reading XP now; the reviewed list is downloaded for everyone.
  await checkAccount().catch(() => undefined);
  const { next } = await refreshLists({ active: true });
  const settings = await getSettings();
  await applyRules(await getBlocklist(), settings);
  if (next) await checkPolicyChanges(next);
}

async function setup(): Promise<void> {
  await ensureLists();
  const settings = await getSettings();
  await set(KEYS.settings, settings); // writes defaults on first run
  await applyRules(await getBlocklist(), settings);
  await syncExtraSites(settings);
  await syncPageWatch();
  chrome.alarms.create("refresh-lists", { periodInMinutes: LIST_REFRESH_MINUTES, delayInMinutes: 1 });
}

chrome.runtime.onInstalled.addListener((details) => {
  void setup().then(() => refreshAll());
  if (details.reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL("options.html#welcome") });
});
chrome.runtime.onStartup.addListener(() => void setup().then(() => checkAccount()).catch(() => undefined));
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "refresh-lists") void refreshAll();
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;
  if (KEYS.settings in changes || KEYS.blocklist in changes) {
    const settings = await getSettings();
    await applyRules(await getBlocklist(), settings);
    if (KEYS.settings in changes) await syncExtraSites(settings);
    // Joining fetches the reviewed list right away instead of at the next daily refresh.
    const before = (changes[KEYS.settings]?.oldValue as Partial<Settings> | undefined)?.member;
    if (KEYS.settings in changes && settings.member && before !== true) void refreshAll();
  }
});

// ------------------------------------------------------------ backup: read the policy in a background tab

async function readInTab(site: string, originTabId: number, verdict: SiteVerdict, swan = false, url?: string): Promise<void> {
  const st0 = await tabState(originTabId);
  await saveTabState(originTabId, { ...st0, scanning: true });
  const ok = await readPoliciesInTabs(site, originTabId, verdict).catch(() => false);
  const settings = await getSettings();
  const st = await tabState(originTabId);
  st.scanning = false;
  st.verdict = await verdictFor(site);
  await evaluateTab(originTabId, st, settings, !swan);
  void ok;
  await finishSwan(originTabId, settings, swan, url);
}

// ------------------------------------------------------------ messages

async function handle(msg: Message, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const tabId = sender.tab?.id;
  switch (msg.type) {
    case "caught":
      await countCatch(msg.groups);
      return true;

    case "pageReport": {
      if (tabId === undefined || sender.frameId !== 0) return false;
      if (isReadingTab(tabId)) return false; // a tab Halo opened to read a policy
      const settings = await getSettings();
      const report: PageReport = { ...msg.report, site: siteOf(sender.tab?.url ?? msg.report.site) };
      const st = await tabState(tabId);
      st.report = report;
      if (settings.policyVerdicts) st.verdict = await verdictFor(report.site);
      await recordVisit(report.site, settings);
      await evaluateTab(tabId, st, settings);
      return true;
    }

    case "policyLinks": {
      if (tabId === undefined || sender.frameId !== 0 || isReadingTab(tabId)) return false;
      const settings = await getSettings();
      if (!settings.policyVerdicts) return false;
      const site = siteOf(sender.tab?.url ?? msg.site);
      const url = sender.tab?.url;
      const swan = await startSwan(tabId, site, settings, url);
      const list = await reviewedList();
      if (list && lookupSite(list.sites, site)) {
        // the reviewed list wins
        const st = await tabState(tabId);
        st.verdict = await verdictFor(site);
        await evaluateTab(tabId, st, settings, !swan);
        await finishSwan(tabId, settings, swan, url);
        return true;
      }
      // Reading a site's policy pages needs access to that site, which the person may not have given.
      const canRead = await hasAllSites();
      const cached = lookupSite(await getAutoVerdicts(), site);
      let verdict = cached;
      if (!isFresh(cached) && settings.autoScan && canRead) {
        const st = await tabState(tabId);
        await saveTabState(tabId, { ...st, scanning: true });
        verdict = await autoScan(site, msg.links);
      }
      const st = await tabState(tabId);
      st.scanning = false;
      st.verdict = verdict;
      await evaluateTab(tabId, st, settings, !swan);
      // Backup: the policy couldn't be read in the background, so read it in a background tab.
      if (canRead && settings.autoScan && settings.openPolicyTabs && needsTabRead(verdict)) {
        void readInTab(site, tabId, verdict!, swan, url);
        return true;
      }
      await finishSwan(tabId, settings, swan, url);
      return true;
    }

    case "getTabState": {
      // Re-read the verdict: it may have been filled in since (e.g. from a rendered policy page).
      const st = await tabState(msg.tabId);
      if (st.report && !st.scanning) {
        const settings = await getSettings();
        if (settings.policyVerdicts) st.verdict = await verdictFor(st.report.site);
        return evaluateTab(msg.tabId, st, settings, false);
      }
      return st;
    }

    case "renderedPolicy": {
      if (tabId === undefined || sender.frameId !== 0) return false;
      const settings = await getSettings();
      if (!settings.policyVerdicts || !settings.autoScan) return false;
      const site = siteOf(sender.tab?.url ?? msg.site);
      const list = await reviewedList();
      if (list && lookupSite(list.sites, site)) return true; // the reviewed list wins
      // Only accept clauses from the page the tab is actually on.
      if ((sender.tab?.url ?? "").split("#")[0] !== msg.url) return false;
      await mergeRendered(site, msg);
      if (isReadingTab(tabId)) {
        readingTabDone(tabId, msg.textLength >= 400);
        return true;
      }
      const st = await tabState(tabId);
      st.verdict = await verdictFor(site);
      await evaluateTab(tabId, st, settings);
      return true;
    }

    case "getVerdict":
      return verdictFor(msg.site);

    case "rescan": {
      await forgetAutoVerdict(msg.site);
      await forgetAttempt(msg.site);
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]?.id !== undefined) chrome.tabs.sendMessage(tabs[0].id, { type: "rescanPolicyLinks" }).catch(() => {});
      return true;
    }

    case "openDetails": {
      // The page bar's Details button: open the toolbar popup if Chrome allows it, else the same view in a small window.
      if (tabId === undefined) return false;
      try {
        await chrome.action.openPopup({ windowId: sender.tab?.windowId });
        return true;
      } catch {
        const url = chrome.runtime.getURL(`popup.html?tabId=${tabId}`);
        // Safari may refuse a popup window; a tab still shows the same view.
        await chrome.windows.create({ url, type: "popup", width: 416, height: 640, focused: true }).catch(() => chrome.tabs.create({ url }));
        return true;
      }
    }

    case "muteBar": {
      const muted = (await get<Record<string, boolean>>(KEYS.barMuted)) ?? {};
      muted[msg.site] = true;
      await set(KEYS.barMuted, muted);
      return true;
    }

    case "reportError":
      await recordError(msg.where.slice(0, 40), msg.message);
      return true;

    case "listsRefresh":
      await refreshAll();
      return true;

    case "settingsChanged":
      return true;

    // ---- human check. Only Halo's own pages may change settings or save a passkey.
    case "syncAccess":
      if (sender.tab) return false; // only Halo's own pages
      await syncPageWatch();
      return true;

    case "updateSettings": {
      if (!fromOwnPage(sender)) return { ok: false };
      // Pro comes from the Sanity account (licence.ts), never from a settings page.
      const { member: _member, ...patch } = msg.patch;
      msg.patch = patch;
      const what = weakens(await getSettings(), msg.patch);
      if (what && !(await humanCheck("settings", what))) return { ok: false, settings: await getSettings() };
      return { ok: true, settings: await updateSettings(msg.patch) };
    }
    case "sanityAccount":
      if (!fromOwnPage(sender)) return undefined;
      return msg.refresh ? checkAccount() : accountStatus();
    case "sanitySignIn":
      return fromOwnPage(sender) ? signIn(msg.email, msg.password) : undefined;
    case "sanitySignOut":
      if (fromOwnPage(sender)) await signOut();
      return true;
    case "xpArticle":
    case "xpClaim": {
      // Only Halo's script on Sanity's own site asks about reading XP.
      const tabId = sender.tab?.id;
      if (!fromSanity(sender) || tabId === undefined) return undefined;
      if (msg.type === "xpArticle") {
        const info = await xpArticle(msg.slug);
        xpBadges.set(tabId, info.kind === "reading" ? { text: "XP", color: "#D9A914" } : null);
        await showXpBadge(tabId);
        return info;
      }
      const r = await xpClaim(msg.slug);
      if (r.status === "awarded") {
        xpBadges.set(tabId, { text: `+${r.xp ?? ""}`, color: "#2E9E4F" });
        await showXpBadge(tabId);
      }
      return r;
    }
    case "humanCheck":
      return { ok: await humanCheck(msg.reason, undefined, msg.force === true && fromOwnPage(sender)) };
    case "humanEnroll": {
      if (!fromOwnPage(sender)) return { ok: false };
      const s = await getSettings();
      // Replacing a passkey while the check is on would let anyone swap in their own: confirm with the old one.
      if (s.humanCheck && !(await humanCheck("settings", "set up Touch ID again"))) return { ok: false };
      await set(KEYS.humanKey, msg.key);
      await updateSettings({ humanCheck: true });
      return { ok: true };
    }
    case "humanChallenge":
      return fromOwnPage(sender) ? challengeFor(msg.id) : undefined;
    case "humanAssertion":
      return { ok: fromOwnPage(sender) && (await humanAnswer(msg.id, msg.assertion)) };
    case "humanCancel":
      if (fromOwnPage(sender)) humanCancel(msg.id);
      return true;
  }
}

/** The XP script's messages come from a tab on sanityquery.com (its own content script, top frame). */
function fromSanity(sender: chrome.runtime.MessageSender): boolean {
  try {
    const host = new URL(sender.tab?.url ?? sender.url ?? "").hostname;
    return sender.id === chrome.runtime.id && sender.frameId === 0 && (host === "sanityquery.com" || host === "www.sanityquery.com");
  } catch {
    return false;
  }
}

/** Reading-XP badges by tab ("XP" while an article is earning, "+25" once earned). They win over the usual badge. */
const xpBadges = new Map<number, { text: string; color: string } | null>();
async function showXpBadge(tabId: number): Promise<void> {
  const b = xpBadges.get(tabId);
  if (!b) {
    xpBadges.delete(tabId);
    await updateBadge(tabId, await tabState(tabId)).catch(() => {});
    return;
  }
  await chrome.action.setBadgeBackgroundColor({ tabId, color: b.color }).catch(() => {});
  await chrome.action.setBadgeText({ tabId, text: b.text }).catch(() => {});
}
chrome.tabs.onRemoved.addListener((tabId) => xpBadges.delete(tabId));

/** Messages from Halo's own pages (popup, settings, confirm), not from scripts running inside websites. */
function fromOwnPage(sender: chrome.runtime.MessageSender): boolean {
  return !sender.tab?.url?.startsWith("http") && (sender.url ?? "").startsWith(chrome.runtime.getURL(""));
}

chrome.runtime.onMessage.addListener((msg: Message, sender, sendResponse) => {
  // Only this extension's own scripts and pages may talk to the worker.
  if (sender.id !== chrome.runtime.id) return false;
  handle(msg, sender).then(sendResponse, (e) => {
    console.warn("[Sanity Halo]", e);
    void recordError(`background:${(msg as Message)?.type ?? "?"}`, e);
    sendResponse(undefined);
  });
  return true;
});
