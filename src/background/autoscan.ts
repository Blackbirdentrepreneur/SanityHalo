// Layer 3 auto-scan for sites not on the reviewed list. The background worker fetches the site's
// own policy pages from the user's browser (no cookies) and runs the keyword rules locally.
// Nothing about the site or the result is sent anywhere.
import { AUTO_VERDICT_TTL_DAYS, MAX_POLICY_BYTES, MAX_POLICY_PAGES } from "../shared/config";
import { analyzePolicy, htmlToText, looksEnglish } from "../policy/analyze";
import { sameOwner } from "../shared/settings";
import { KEYS, get, set } from "../shared/storage";
import type { PolicyFlag, SiteVerdict } from "../shared/types";


export function kindOf(url: string, title = ""): SiteVerdict["policies"][number]["kind"] {
  const s = (url + " " + title).toLowerCase();
  if (s.includes("privacy")) return "privacy";
  if (s.includes("disclaimer")) return "disclaimer";
  if (/terms|tos\b|conditions|user-agreement|legal/.test(s)) return "terms";
  return "other";
}

async function fetchText(url: string): Promise<{ html: string; finalUrl: string } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { credentials: "omit", redirect: "follow", signal: ctrl.signal, headers: { Accept: "text/html" } });
    if (!res.ok || !/text\/html|application\/xhtml/.test(res.headers.get("content-type") ?? "")) return null;
    const html = await res.text();
    return { html: html.slice(0, MAX_POLICY_BYTES), finalUrl: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getAutoVerdicts(): Promise<Record<string, SiteVerdict>> {
  return (await get<Record<string, SiteVerdict>>(KEYS.autoVerdicts)) ?? {};
}

export function isFresh(v: SiteVerdict | undefined): boolean {
  return !!v && Date.now() - Date.parse(v.checkedAt) < AUTO_VERDICT_TTL_DAYS * 86400_000;
}

const inFlight = new Map<string, Promise<SiteVerdict>>();

export function autoScan(site: string, links: string[]): Promise<SiteVerdict> {
  const running = inFlight.get(site);
  if (running) return running;
  const p = doScan(site, links).finally(() => inFlight.delete(site));
  inFlight.set(site, p);
  return p;
}

async function doScan(site: string, links: string[]): Promise<SiteVerdict> {
  // Only the company's own pages (its domain or a sister domain with the same name): the content script found these links on the page, so check again here.
  const safe = links
    .filter((l) => {
      try {
        const u = new URL(l);
        return /^https?:$/.test(u.protocol) && sameOwner(u.hostname, site);
      } catch {
        return false;
      }
    })
    .slice(0, MAX_POLICY_PAGES);

  const verdict: SiteVerdict = { site, reviewed: false, checkedAt: new Date().toISOString(), policies: [], flags: [] };
  if (!safe.length) verdict.problem = "no_policy_found";
  else {
    let fetched = 0;
    let english = 0;
    let readable = 0;
    const flags: PolicyFlag[] = [];
    // Listed even if they can't be fetched here, so the backup tab read and the popup link can open them.
    verdict.policies = safe.map((u) => ({ kind: kindOf(u), url: u }));
    for (const url of safe) {
      const page = await fetchText(url);
      if (!page) continue;
      fetched++;
      const text = htmlToText(page.html, page.finalUrl);
      const entry = verdict.policies.find((p) => p.url === url);
      if (entry) Object.assign(entry, { kind: kindOf(page.finalUrl, text.title), url: page.finalUrl });
      if (text.text.length < 400) continue; // probably drawn by JavaScript after load
      readable++;
      if (!looksEnglish(text.text, text.lang)) continue;
      english++;
      for (const f of analyzePolicy(text, page.finalUrl)) if (!flags.some((x) => x.quote === f.quote)) flags.push(f);
    }
    verdict.flags = flags;
    if (!fetched) verdict.problem = "fetch_failed";
    else if (!readable) verdict.problem = "js_only";
    else if (!english) verdict.problem = "not_english";
    verdict.optOutUrl = flags.find((f) => f.category === "opt_out" && f.link)?.link;
  }
  const all = await getAutoVerdicts();
  all[site] = verdict;
  // Keep the cache small: newest 500 sites.
  const trimmed = Object.fromEntries(Object.entries(all).sort((a, b) => b[1].checkedAt.localeCompare(a[1].checkedAt)).slice(0, 500));
  await set(KEYS.autoVerdicts, trimmed);
  return verdict;
}

export async function forgetAutoVerdict(site: string): Promise<void> {
  const all = await getAutoVerdicts();
  delete all[site];
  await set(KEYS.autoVerdicts, all);
}

/**
 * Merge clauses read from a policy page as drawn in the browser (see page-watch readRenderedPolicy).
 * Updates every auto-checked site owned by the same domain, so reddit.com's verdict is fixed when
 * you open www.reddit.com/policies/privacy-policy, and twitch.tv's when you open legal.twitch.com.
 */
export async function mergeRendered(pageSite: string, msg: { url: string; title?: string; flags: PolicyFlag[]; textLength: number; english: boolean }): Promise<string[]> {
  if (msg.textLength < 400) return [];
  const all = await getAutoVerdicts();
  const targets = new Set([pageSite, ...Object.keys(all).filter((k) => sameOwner(k, pageSite))]);
  const updated: string[] = [];
  for (const site of targets) {
    const v: SiteVerdict = all[site] ?? { site, reviewed: false, checkedAt: new Date().toISOString(), policies: [], flags: [] };
    if (!v.policies.some((p) => p.url === msg.url)) v.policies.push({ kind: kindOf(msg.url, msg.title), url: msg.url });
    if (msg.english) {
      for (const f of msg.flags) if (!v.flags.some((x) => x.quote === f.quote)) v.flags.push(f);
      delete v.problem;
      v.optOutUrl = v.optOutUrl ?? v.flags.find((f) => f.category === "opt_out" && f.link)?.link;
    } else if (!v.flags.length) {
      v.problem = "not_english";
    }
    v.checkedAt = new Date().toISOString();
    all[site] = v;
    updated.push(site);
  }
  await set(KEYS.autoVerdicts, all);
  return updated;
}
