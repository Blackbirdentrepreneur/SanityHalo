// Runs on AI chat sites, and on every site once the person allows it (top frame only). Two jobs, neither of which touches what the user types:
//  1. Layer 2 report: which known AI chat and session-replay services this page loads.
//  2. Layer 3 auto-scan: find the page's own policy links (Privacy, Terms) for the background to check.
// No network requests here. The background worker does the policy fetches.
import { lookupSite, sameOwner as sameCompany, siteOf } from "../shared/settings";
import { KEYS, getBlocklist, getSettings } from "../shared/storage";
import type { Blocklist, PageReport, Settings } from "../shared/types";
import { analyzePolicy, htmlToText, looksEnglish } from "../policy/analyze";
import { isPolicyPage, looksLikePolicyLink } from "../policy/links";
import { alive, sendSafe, whenOrphaned } from "./runtime";
import { setTheme, showBar, showPeekLoading, showPeekResult, uiState } from "./ui/overlay";

const site = siteOf(location.hostname);
let settings: Settings | null = null;
let blocklist: Blocklist | undefined;
const seenUrls = new Set<string>();
let lastSent = "";

function hostMatches(urlHost: string, domains: string[]): boolean {
  return domains.some((d) => urlHost === d || urlHost.endsWith("." + d));
}

function isAllowed(serviceId: string): boolean {
  const allowed = settings ? lookupSite(settings.allowedServices, site) : undefined;
  return !!allowed && (allowed.includes("*") || allowed.includes(serviceId));
}

function collectUrls(): void {
  document.querySelectorAll<HTMLScriptElement | HTMLIFrameElement>("script[src], iframe[src]").forEach((el) => seenUrls.add(el.src));
  document.querySelectorAll<HTMLLinkElement>("link[rel=preload][href], link[rel=modulepreload][href], link[rel=preconnect][href]").forEach((el) => seenUrls.add(el.href));
  for (const e of performance.getEntriesByType("resource") as PerformanceResourceTiming[]) seenUrls.add(e.name);
}

function buildReport(): PageReport {
  const services: PageReport["services"] = [];
  if (!blocklist) return { site, services };
  const hosts = new Set<string>();
  for (const u of seenUrls) {
    try {
      hosts.add(new URL(u, location.href).hostname.toLowerCase());
    } catch {
      /* ignore */
    }
  }
  for (const svc of blocklist.services) {
    // A service hosted on this same site (e.g. a company's own chat domain) isn't a third party.
    if (hostMatches(location.hostname, svc.domains)) continue;
    if ([...hosts].some((h) => hostMatches(h, svc.domains))) {
      services.push({ id: svc.id, name: svc.name, category: svc.category, blocked: !!settings?.scriptBlocking && !isAllowed(svc.id) });
    }
  }
  return { site, services };
}

let reportTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleReport(): void {
  clearTimeout(reportTimer);
  reportTimer = setTimeout(() => {
    if (!alive()) return;
    collectUrls();
    const report = buildReport();
    const key = JSON.stringify(report);
    if (key === lastSent) return;
    lastSent = key;
    sendSafe({ type: "pageReport", report });
  }, 400);
}

function sameOwner(url: URL): boolean {
  return sameCompany(url.hostname, site);
}

/** Every open shadow root on the page, nested ones included (many sites draw footers in web components). */
function openShadowRoots(root: ParentNode = document, out: ShadowRoot[] = []): ShadowRoot[] {
  for (const el of root.querySelectorAll("*")) {
    const sr = (el as Element).shadowRoot;
    if (sr) {
      out.push(sr);
      openShadowRoots(sr, out);
    }
  }
  return out;
}

function allAnchors(): HTMLAnchorElement[] {
  const roots: ParentNode[] = [document, ...openShadowRoots()];
  return roots.flatMap((r) => [...r.querySelectorAll<HTMLAnchorElement>("a[href]")]);
}

function findPolicyLinks(): string[] {
  const out = new Map<string, number>();
  allAnchors().forEach((a, i) => {
    let url: URL;
    try {
      url = new URL(a.href, location.href);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol) || !sameOwner(url)) return;
    const text = a.textContent || a.getAttribute("aria-label") || "";
    if (!looksLikePolicyLink(text, url)) return;
    url.hash = "";
    // Prefer links in footers (where policies live), and privacy over terms.
    const inFooter = a.closest("footer, [role=contentinfo], [class*=footer i], [id*=footer i]") ? 1000 : 0;
    const t = text + url.pathname;
    // Companies disclose AI use in their privacy policy, terms and disclaimers: keep one of each where there is one.
    const score = inFooter + i + (/privacy/i.test(t) ? 500 : 0) + (/\bai\b|artificial/i.test(t) ? 450 : 0) + (/terms|agreement|conditions/i.test(t) ? 400 : 0) + (/disclaimer/i.test(t) ? 300 : 0);
    out.set(url.href, Math.max(out.get(url.href) ?? 0, score));
  });
  return [...out.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([u]) => u);
}

/**
 * When the page you're on is itself a privacy policy or terms page, read it as drawn in the browser.
 * This catches policies that only appear after JavaScript runs, which the background fetch can't see.
 * Only the public policy's flagged clauses are sent to the background worker, never anything typed.
 */
function readRenderedPolicy(force = false, attempt = 0): void {
  if (!settings?.policyVerdicts || !settings.autoScan) return;
  if (!force && !isPolicyPage(new URL(location.href), document.title)) return;
  const roots = openShadowRoots();
  const el = document.documentElement as HTMLElement & { getHTML?: (o: object) => string };
  const html = el.getHTML ? el.getHTML({ serializableShadowRoots: true, shadowRoots: roots }) : el.outerHTML;
  const url = location.href.split("#")[0];
  const page = htmlToText(html, url);
  const english = looksEnglish(page.text, document.documentElement.lang?.toLowerCase());
  const flags = english ? analyzePolicy(page, url) : [];
  // The policy may still be drawing: try again a couple of times before reporting a short page.
  if (page.text.length < 400 && attempt < 2) {
    setTimeout(() => readRenderedPolicy(force, attempt + 1), 2500);
    return;
  }
  chrome.runtime
    .sendMessage({ type: "renderedPolicy", site, url, title: page.title, flags, textLength: page.text.length, english })
    .catch(() => {});
}

function sendPolicyLinks(): void {
  if (!settings?.policyVerdicts || !settings.autoScan) return;
  sendSafe({ type: "policyLinks", site, links: findPolicyLinks() });
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  // Extension-only: lets tests check what's on screen. The page itself can't send this.
  if (msg?.type === "uiState") {
    reply(uiState());
    return;
  }
  const details = () => sendSafe({ type: "openDetails" });
  if (msg?.type === "saysVsDoes") {
    showBar({
      title: "Says one thing, does another",
      text: `${site}'s policy doesn't mention AI, but this page loads ${msg.services.join(" and ")}, an AI chat widget that can read what you type.${msg.blocked ? " Shield blocked it." : ""}`,
      onDetails: details,
    });
  }
  // The swan: jumping dots while the policy is read, then a check or a cross, then the compact summary.
  if (msg?.type === "peek" && msg.state === "loading") showPeekLoading(details);
  if (msg?.type === "peek" && msg.state === "done") {
    showPeekResult(msg.tone, {
      title: msg.title,
      chips: msg.chips,
      text: msg.text,
      onDetails: details,
      onMute: () => sendSafe({ type: "muteBar", site: msg.site }),
      muteLabel: `Don't show this for ${msg.site}`,
    });
  }
  if (msg?.type === "rescanPolicyLinks") sendPolicyLinks();
  // Shield opened this tab to read the policy (backup for policies that only appear in the browser).
  if (msg?.type === "readPolicyNow") setTimeout(() => readRenderedPolicy(true), 1500);
});

async function start(): Promise<void> {
  [settings, blocklist] = await Promise.all([getSettings(), getBlocklist()]);
  setTheme(settings.theme);
  scheduleReport();
  const observer = new MutationObserver((records) => {
    if (!alive()) return observer.disconnect();
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n instanceof HTMLScriptElement || n instanceof HTMLIFrameElement || (n instanceof Element && n.querySelector("script[src], iframe[src]"))) {
          scheduleReport();
          return;
        }
      }
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  whenOrphaned(() => {
    observer.disconnect();
    clearTimeout(reportTimer);
  });
  const afterLoad = () => {
    setTimeout(sendPolicyLinks, 1500);
    setTimeout(readRenderedPolicy, 2500);
  };
  if (document.readyState === "complete") afterLoad();
  else addEventListener("load", afterLoad, { once: true });
  // Late-loading widgets often arrive a few seconds after load.
  setTimeout(scheduleReport, 4000);
}

// The background can also inject this script into open tabs right after "all sites" is turned on,
// so make sure it only runs once per page.
const once = globalThis as { __sanityShieldPageWatch?: boolean };
if (!once.__sanityShieldPageWatch) {
  once.__sanityShieldPageWatch = true;
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "local") return;
    if (KEYS.settings in changes || KEYS.blocklist in changes) {
      [settings, blocklist] = await Promise.all([getSettings(), getBlocklist()]);
      setTheme(settings.theme);
      lastSent = "";
      scheduleReport();
    }
  });
  void start();
}
