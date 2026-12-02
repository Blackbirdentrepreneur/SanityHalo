// Reading XP on Sanity's blog. The content script (content/xp-watch.ts) only says which article is open
// and, once a minute has passed and most of it has been read, asks to claim; it makes no requests itself.
// This worker asks Sanity, as the signed-in writer: Sanity's server starts the timer, checks it, and gives
// the XP, so the extension can't award XP on its own. Only the article's address leaves the page.
import { accountConfigured, freshSession, rpc, select } from "./licence";
import { getSettings } from "../shared/storage";

export const XP_PER_EXTRA_MATCH = 50;

export interface XpArticleInfo {
  kind: "none" | "reading" | "earned";
  xp?: number;
  balance?: number | null;
}

export interface XpClaimResult {
  status: "awarded" | "already" | "too_soon" | "daily_cap" | "unavailable";
  xp?: number;
  balance?: number;
  read?: number;
  total?: number;
  next?: { slug: string; title: string };
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,199}$/;

async function session() {
  if (!accountConfigured() || !(await getSettings()).readingXp) return undefined;
  return freshSession();
}

/** An article was opened: does it pay XP, and has this writer earned it already? Starts Sanity's timer. */
export async function xpArticle(slug: string): Promise<XpArticleInfo> {
  if (!SLUG.test(slug)) return { kind: "none" };
  const s = await session();
  if (!s) return { kind: "none" };
  try {
    const rows = await rpc<{ xp: number; earned: boolean }[]>("start_article_read", s.accessToken, { p_slug: slug });
    const row = rows?.[0];
    if (!row || !row.xp) return { kind: "none" };
    const balance = await rpc<number>("get_xp_balance", s.accessToken).catch(() => null);
    return { kind: row.earned ? "earned" : "reading", xp: row.xp, balance };
  } catch {
    return { kind: "none" };
  }
}

/** Reading done: ask Sanity for the XP. Also reports how many articles are read and which to read next. */
export async function xpClaim(slug: string): Promise<XpClaimResult> {
  if (!SLUG.test(slug)) return { status: "unavailable" };
  const s = await session();
  if (!s) return { status: "unavailable" };
  try {
    const rows = await rpc<{ status: string; xp: number; balance: number }[]>("claim_article_xp", s.accessToken, { p_slug: slug });
    const row = rows?.[0];
    if (!row) return { status: "unavailable" };
    let status = row.status as XpClaimResult["status"];
    let xp = row.xp;
    if (status === "already") {
      // The website's own page may have claimed it a moment ago: that still counts as earned now.
      const r = await select<{ awarded_at: string | null }[]>(`article_reads?slug=eq.${slug}&select=awarded_at`, s.accessToken);
      const at = r?.[0]?.awarded_at ? Date.parse(r[0].awarded_at) : 0;
      if (Date.now() - at < 3 * 60_000) {
        status = "awarded";
        const a = await select<{ xp: number }[]>(`xp_articles?slug=eq.${slug}&select=xp`, s.accessToken);
        xp = a?.[0]?.xp ?? 0;
      }
    }
    if (status !== "awarded" && status !== "already" && status !== "too_soon" && status !== "daily_cap") return { status: "unavailable" };
    const out: XpClaimResult = { status, xp, balance: row.balance };
    if (status === "awarded") Object.assign(out, await progress(s.accessToken, slug));
    return out;
  } catch {
    return { status: "unavailable" };
  }
}

async function progress(token: string, current: string): Promise<Pick<XpClaimResult, "read" | "total" | "next">> {
  try {
    const arts = await select<{ slug: string }[]>("xp_articles?active=eq.true&select=slug", token);
    const slugs = arts.map((a) => a.slug);
    const reads = await select<{ slug: string; awarded_at: string | null }[]>("article_reads?select=slug,awarded_at", token);
    const done = new Set(reads.filter((r) => r.awarded_at).map((r) => r.slug));
    done.add(current);
    const unread = slugs.filter((x) => !done.has(x));
    let next: XpClaimResult["next"];
    if (unread.length) {
      const list = unread.map((x) => encodeURIComponent(x)).join(",");
      const posts = await select<{ slug: string; title: string }[]>(`posts?slug=in.(${list})&is_live=eq.true&select=slug,title`, token);
      if (posts[0]) next = { slug: posts[0].slug, title: posts[0].title };
    }
    return { read: slugs.filter((x) => done.has(x)).length, total: slugs.length, next };
  } catch {
    return {};
  }
}
