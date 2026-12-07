// Halo only asks for the AI chat sites when it's installed. Reading every other site (the swan,
// policy verdicts and the hidden-script report) is opt-in: the person grants it from the popup or settings,
// and the browser shows its own warning then, when the reason is right in front of them.
export const ALL_SITES = ["http://*/*", "https://*/*"];

/** Safari: true when this is the Safari build. Safari keeps its own per-site access list and may answer
 *  for "<all_urls>" rather than the two patterns, so both forms are checked and asked for there. */
export const IS_SAFARI = process.env.BROWSER === "safari";
const SAFARI_ALL = ["<all_urls>"];

async function contains(origins: string[]): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins });
  } catch {
    return false;
  }
}

export async function hasAllSites(): Promise<boolean> {
  if (await contains(ALL_SITES)) return true;
  return IS_SAFARI ? contains(SAFARI_ALL) : false;
}

/** Must be called from a click. Resolves false if the person says no or the browser can't ask. */
export async function requestAllSites(): Promise<boolean> {
  try {
    if (await chrome.permissions.request({ origins: ALL_SITES })) return true;
  } catch {
    // Safari can refuse the two patterns outright; it may still accept "<all_urls>".
  }
  if (!IS_SAFARI) return false;
  try {
    if (await chrome.permissions.request({ origins: SAFARI_ALL })) return true;
  } catch {
    // fall through
  }
  // Safari sometimes grants without saying so: ask it what it has now.
  return hasAllSites();
}

/** Turns all-site access off again (both forms on Safari). */
export async function removeAllSites(): Promise<void> {
  await chrome.permissions.remove({ origins: ALL_SITES }).catch(() => {});
  if (IS_SAFARI) await chrome.permissions.remove({ origins: SAFARI_ALL }).catch(() => {});
}
