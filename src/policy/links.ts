// Deciding which links on a page are the site's own policy pages. Pure, so it's unit-tested.

// Link text that names a policy. Short, because a post titled "Legal advice about my gas meter" isn't one.
const POLICY_TEXT = /^(?:our |the |your )?(?:privacy(?: policy| notice| statement| center| centre| & cookies?)?|(?:global )?privacy & terms|terms(?: (?:of (?:service|use|sale)|and conditions|& conditions))?|conditions of use|user agreement|legal(?: notice| information| terms)?|data (?:policy|protection(?: policy)?)|cookie (?:policy|notice)|policies|(?:website |legal |site )?disclaimers?|(?:responsible )?ai (?:policy|disclosure|notice|terms|principles)|(?:use of|our use of) (?:ai|artificial intelligence)|artificial intelligence (?:policy|disclosure|notice))$/i;

// A path segment that is a policy page: "privacy", "privacy-policy", "terms_of_service", "legal", "tos"...
// The word must be the whole segment or followed by a separator, so "/r/LegalAdviceUK" doesn't count.
const POLICY_SEGMENT = /^(?:privacy|terms|tos|legal|policies|policy|conditions|user-?agreement|data-?policy|privacy-?notice|privacy-?policy|terms-?of-?(?:service|use)|disclaimers?|ai-?(?:policy|disclosure|notice|terms|principles))(?:[-_.][a-z0-9-_.]*)?$/i;

export function isPolicySegmentPath(pathname: string): boolean {
  const segs = pathname.split("/").filter(Boolean);
  // Policy pages sit near the top of a site, not deep inside user content.
  if (segs.length > 4) return false;
  return segs.some((s) => POLICY_SEGMENT.test(decodeURIComponent(s)));
}

export function cleanLinkText(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[.:›»>]+$/, "").trim();
}

/** True when a link looks like one of the site's own policy pages. */
export function looksLikePolicyLink(text: string, url: URL): boolean {
  const t = cleanLinkText(text);
  if (t.length > 40) return false;
  if (/cookie/i.test(t) && !/privacy/i.test(t) && !/policy|notice/i.test(t)) return false; // "Cookie settings" buttons
  return POLICY_TEXT.test(t) || (t.length <= 30 && isPolicySegmentPath(url.pathname) && !/^\s*$/.test(t));
}

/** True when the page itself is a policy page (used to read it as rendered). */
export function isPolicyPage(url: URL, title: string): boolean {
  if (isPolicySegmentPath(url.pathname)) return true;
  return /\b(privacy (?:policy|notice|statement)|terms of (?:service|use)|user agreement|disclaimer|ai (?:policy|disclosure))\b/i.test(title) && url.pathname.split("/").filter(Boolean).length <= 3;
}
