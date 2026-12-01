// Where the background worker downloads Shield's lists. These are the only network requests
// Shield makes, apart from fetching a site's own policy pages for auto-scan.
// Static JSON on Cloudflare, published by the Black Swan list server.
// The public AI-script blocklist and reviewed policy list are shared with Black Swan (a Blackbird project).
export const LIST_BASE_URL = "https://lists.black-bird.cc/blackswan/v1";

export const LIST_FILES = {
  verdicts: `${LIST_BASE_URL}/verdicts.json`,
  blocklist: `${LIST_BASE_URL}/blocklist.json`,
} as const;

/** Membership prices, shown in settings. Payments aren't wired up yet: see src/background/licence.ts. */
export const PRICE_YEARLY = "$12 a year";
export const PRICE_MONTHLY = "$1.49 a month";

export const LIST_REFRESH_MINUTES = 24 * 60;
export const AUTO_VERDICT_TTL_DAYS = 7;
export const MAX_POLICY_PAGES = 4;
export const MAX_POLICY_BYTES = 3_000_000;
