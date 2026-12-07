// Where the background worker downloads Halo's lists. These are the only network requests
// Halo makes, apart from fetching a site's own policy pages for auto-scan.
// Static JSON on Cloudflare, published by the Black Swan list server.
// The public AI-script blocklist and reviewed policy list are shared with Black Swan (a Blackbird project).
export const LIST_BASE_URL = "https://lists.black-bird.cc/blackswan/v1";

export const LIST_FILES = {
  verdicts: `${LIST_BASE_URL}/verdicts.json`,
  blocklist: `${LIST_BASE_URL}/blocklist.json`,
} as const;


/**
 * Policy change alerts (telling Pro writers when a reviewed site changes its policy) are switched off for now.
 * While false, the Policy alerts page, its settings and its notifications are gone, and nothing is recorded for them.
 */
export const POLICY_ALERTS_ENABLED = false;

export const LIST_REFRESH_MINUTES = 24 * 60;
export const AUTO_VERDICT_TTL_DAYS = 7;
export const MAX_POLICY_PAGES = 4;
export const MAX_POLICY_BYTES = 3_000_000;
