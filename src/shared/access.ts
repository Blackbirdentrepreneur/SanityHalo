// Shield only asks for the AI chat sites when it's installed. Reading every other site (the swan,
// policy verdicts and the hidden-script report) is opt-in: the person grants it from the popup or settings,
// and the browser shows its own warning then, when the reason is right in front of them.
export const ALL_SITES = ["http://*/*", "https://*/*"];

export async function hasAllSites(): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins: ALL_SITES });
  } catch {
    return false;
  }
}

/** Must be called from a click. Resolves false if the person says no or the browser can't ask. */
export async function requestAllSites(): Promise<boolean> {
  try {
    return await chrome.permissions.request({ origins: ALL_SITES });
  } catch {
    return false;
  }
}
