// Layer 2: turns the AI-script blocklist into declarativeNetRequest rules.
// Chrome applies them itself, so Shield never sees the requests it blocks.
import type { Blocklist, Settings } from "../shared/types";

type Rule = chrome.declarativeNetRequest.Rule;

const BLOCKED_TYPES = ["script", "sub_frame", "xmlhttprequest", "websocket", "ping", "image", "media", "font", "stylesheet", "other"] as chrome.declarativeNetRequest.ResourceType[];

/** Pure: the full dynamic rule set for these settings. Exported for tests. */
export function buildRules(list: Blocklist, settings: Settings): Rule[] {
  if (!settings.scriptBlocking) return [];
  const rules: Rule[] = [];
  let id = 1;
  for (const svc of list.services) {
    rules.push({
      id: id++,
      priority: 1,
      action: { type: "block" as chrome.declarativeNetRequest.RuleActionType },
      condition: {
        requestDomains: svc.domains,
        // Never break the service's own website.
        excludedInitiatorDomains: svc.domains,
        resourceTypes: BLOCKED_TYPES,
      },
    });
  }
  // Per-site allows (Free): a widget the user allowed on a site loads there again.
  for (const [site, ids] of Object.entries(settings.allowedServices)) {
    const domains = ids.includes("*") ? list.services.flatMap((s) => s.domains) : list.services.filter((s) => ids.includes(s.id)).flatMap((s) => s.domains);
    if (!domains.length) continue;
    rules.push({
      id: id++,
      priority: 2,
      action: { type: "allow" as chrome.declarativeNetRequest.RuleActionType },
      condition: { initiatorDomains: [site], requestDomains: [...new Set(domains)], resourceTypes: BLOCKED_TYPES },
    });
  }
  return rules;
}

export async function applyRules(list: Blocklist | undefined, settings: Settings): Promise<number> {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const rules = list ? buildRules(list, settings) : [];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existing.map((r) => r.id), addRules: rules });
  return rules.length;
}
