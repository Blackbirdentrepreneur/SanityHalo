// "Copy diagnostic report": what a tester pastes into a bug report. Built on the device, shown in full
// before copying, and never sent anywhere by Shield. It holds no typed text, file contents, manuscript
// names, private words or browsing history: only versions, switches, counts and recent error messages.
import { scanText } from "../detect";
import { KEYS, get, getBlocklist, getManuscripts, getSettings, getVerdictList } from "./storage";
import type { SiteVerdict } from "./types";

export const ERRORS_KEY = "recentErrors"; // chrome.storage.session: { at, where, message }[]

export interface ErrorEntry {
  at: string;
  where: string;
  message: string;
}

/** Keep the last 30 errors for this browser session. Messages are cut short and never include page text. */
export async function recordError(where: string, err: unknown): Promise<void> {
  try {
    const message = (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 200);
    const r = await chrome.storage.session.get(ERRORS_KEY);
    const list = ((r[ERRORS_KEY] as ErrorEntry[]) ?? []).concat({ at: new Date().toISOString(), where, message }).slice(-30);
    await chrome.storage.session.set({ [ERRORS_KEY]: list });
  } catch {
    /* storage not available */
  }
}

/** Quick check that the detectors work in this build. */
function selfTest(): string {
  const cases: [string, string][] = [
    ["card 4111 1111 1111 1111", "card"],
    ["mail a.b@example.com", "email"],
    ["key AKIAIOSFODNN7EXAMPLE", "api_key"],
    ["iban GB82 WEST 1234 5698 7654 32", "iban"],
  ];
  const failed = cases.filter(([t, want]) => !scanText(t, { groups: {}, entropyCheck: false, customWords: [] }).some((f) => f.type === want));
  return failed.length ? `FAILED: ${failed.map((f) => f[1]).join(", ")}` : "passed";
}

export async function buildDiagnosticReport(): Promise<string> {
  const [settings, manuscripts, blocklist, verdicts, autoVerdicts, listsUpdatedAt] = await Promise.all([
    getSettings(),
    getManuscripts(),
    getBlocklist(),
    getVerdictList(),
    get<Record<string, SiteVerdict>>(KEYS.autoVerdicts),
    get<string>(KEYS.listsUpdatedAt),
  ]);
  const rules = await chrome.declarativeNetRequest.getDynamicRules().catch(() => []);
  const errors = ((await chrome.storage.session.get(ERRORS_KEY).catch(() => ({})))[ERRORS_KEY] as ErrorEntry[] | undefined) ?? [];
  const problems: Record<string, number> = {};
  for (const v of Object.values(autoVerdicts ?? {})) if (v.problem) problems[v.problem] = (problems[v.problem] ?? 0) + 1;

  const lines = [
    "Sanity Shield diagnostic report",
    `Generated: ${new Date().toISOString()}`,
    `Version: ${chrome.runtime.getManifest().version}`,
    `Browser: ${navigator.userAgent}`,
    `Detector self-test: ${selfTest()}`,
    "",
    "Settings",
    `  mode=${settings.mode} member=${settings.member}`,
    `  checks: ${Object.entries(settings.groups).map(([k, v]) => `${k}=${v ? "on" : "off"}`).join(" ")} randomStrings=${settings.entropyCheck} uploads=${settings.checkUploads}`,
    `  manuscripts: ${manuscripts.length} (redact=${settings.manuscriptRedact}, autoRedact=${settings.manuscriptAutoRedact})`,
    `  private words: ${settings.customWords.length}`,
    `  per-site modes: ${Object.keys(settings.siteModes).length}, Pro site rules: ${Object.keys(settings.siteRules).length}, extra AI sites: ${settings.extraAiSites.length}`,
    `  script blocking=${settings.scriptBlocking}, sites with allowed widgets: ${Object.keys(settings.allowedServices).length}, blocking rules active: ${rules.length}`,
    `  policy verdicts=${settings.policyVerdicts} autoCheck=${settings.autoScan} backgroundTab=${settings.openPolicyTabs} swan=${settings.pagePeek} saysVsDoes=${settings.saysVsDoesNotice} alerts=${settings.changeAlerts}`,
    "",
    "Lists",
    `  blocklist: v${blocklist?.version ?? "?"} from ${blocklist?.generatedAt ?? "?"}, ${blocklist?.services.length ?? 0} services`,
    `  reviewed verdicts: from ${verdicts?.generatedAt ?? "?"}, ${Object.keys(verdicts?.sites ?? {}).length} sites`,
    `  last list check: ${listsUpdatedAt ?? "never"}`,
    `  auto-checked sites cached: ${Object.keys(autoVerdicts ?? {}).length}${Object.keys(problems).length ? ` (problems: ${Object.entries(problems).map(([k, n]) => `${k}=${n}`).join(", ")})` : ""}`,
    "",
    `Recent errors (this browser session): ${errors.length ? "" : "none"}`,
    ...errors.map((e) => `  ${e.at} [${e.where}] ${e.message}`),
    "",
    "This report has no typed text, file contents, manuscript names, private words or list of sites you visited.",
  ];
  return lines.join("\n");
}
