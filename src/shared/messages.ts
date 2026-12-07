// Messages between content scripts, extension pages and the background worker.
// Content scripts never send typed text in any message: only counts, site names and policy links.
import type { Assertion, HumanKey, HumanReason } from "./human";
import type { DetectorGroup, PageReport, PolicyFlag, Settings, SiteVerdict } from "./types";

export type Message =
  | { type: "caught"; groups: DetectorGroup[] } // a catch happened: count it in local stats
  | { type: "pageReport"; report: PageReport } // page-watch: services seen on this tab
  | { type: "policyLinks"; site: string; links: string[] } // page-watch: footer policy links for auto-scan
  | { type: "getVerdict"; site: string }
  | { type: "getTabState"; tabId: number }
  | { type: "rescan"; site: string }
  // page-watch on a policy page: clauses flagged from the policy as drawn in the browser (public text, never typed text)
  | { type: "renderedPolicy"; site: string; url: string; title?: string; flags: PolicyFlag[]; textLength: number; english: boolean }
  | { type: "listsRefresh" }
  | { type: "reportError"; where: string; message: string } // for the diagnostic report; never page text
  | { type: "openDetails" } // page bar "Details"
  | { type: "muteBar"; site: string } // page bar "Don't show this for this site"
  | { type: "settingsChanged" }
  // Settings pages save through the worker, which asks for Touch ID first when a change lowers protection.
  | { type: "updateSettings"; patch: Partial<Settings> } // -> { ok: boolean; settings: Settings }
  | { type: "syncAccess" } // all-site access may have changed outside Halo (Safari settings) -> true
  | { type: "humanCheck"; reason: HumanReason; force?: boolean } // -> { ok: boolean } (true at once when the check is off, unless forced)
  | { type: "humanEnroll"; key: HumanKey } // settings page made the passkey: save it and turn the check on
  // the confirm window
  | { type: "humanChallenge"; id: string } // -> { challenge, credentialId, reason, what } | undefined
  | { type: "humanAssertion"; id: string; assertion: Assertion } // -> { ok }
  | { type: "humanCancel"; id: string }
  // Sanity Pro (Settings pages only): the account's plan decides the Pro features.
  | { type: "sanityAccount"; refresh?: boolean } // -> AccountStatus
  | { type: "sanitySignIn"; email: string; password: string } // -> AccountStatus
  | { type: "sanitySignOut" }
  // Reading XP (content/xp-watch.ts on sanityquery.com only): the article's slug, never page text.
  | { type: "xpArticle"; slug: string } // -> XpArticleInfo
  | { type: "xpClaim"; slug: string }; // -> XpClaimResult

export interface TabState {
  report?: PageReport;
  verdict?: SiteVerdict;
  scanning?: boolean;
  /** The site the swan was shown for in this tab, so it shows once per site you open, not on every page. */
  peek?: string;
  /** Says-vs-does: the policy doesn't mention AI but the page loads an AI chat widget. */
  mismatch?: { services: string[] };
}

export function send<T = unknown>(msg: Message): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}
