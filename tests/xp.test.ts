import { beforeEach, describe, expect, test } from "bun:test";

// chrome.storage.local and Sanity's server (Supabase), faked.
const store: Record<string, unknown> = {};
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async (k: string | string[] | null) => (k === null ? { ...store } : Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, store[x]]))),
      set: async (o: Record<string, unknown>) => void Object.assign(store, o),
      remove: async (k: string | string[]) => void (Array.isArray(k) ? k : [k]).forEach((x) => delete store[x]),
    },
  },
};
process.env.SANITY_SUPABASE_URL = "https://sanity.example";
process.env.SANITY_SUPABASE_KEY = "public-key";

let server = { started: false, earned: false, awardedAt: "", claim: "awarded", balance: 100 };
let calls: string[] = [];
(globalThis as any).fetch = async (url: string, init: RequestInit = {}) => {
  calls.push(url.replace("https://sanity.example", ""));
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  if (url.endsWith("/rpc/start_article_read")) {
    const { p_slug } = JSON.parse(String(init.body));
    server.started = true;
    return json(200, [{ xp: p_slug === "not-xp" ? 0 : 25, earned: server.earned }]);
  }
  if (url.endsWith("/rpc/get_xp_balance")) return json(200, 75);
  if (url.endsWith("/rpc/claim_article_xp")) return json(200, [{ status: server.claim, xp: server.claim === "awarded" ? 25 : 0, balance: server.balance }]);
  if (url.includes("/rest/v1/article_reads?slug=eq.")) return json(200, [{ awarded_at: server.awardedAt || null }]);
  if (url.includes("/rest/v1/xp_articles?slug=eq.")) return json(200, [{ xp: 25 }]);
  if (url.includes("/rest/v1/xp_articles?active=eq.true")) return json(200, [{ slug: "a" }, { slug: "b" }, { slug: "c" }, { slug: "d" }]);
  if (url.includes("/rest/v1/article_reads?select=")) return json(200, [{ slug: "a", awarded_at: "2026-12-01T00:00:00Z" }, { slug: "b", awarded_at: "2026-12-01T00:00:00Z" }]);
  if (url.includes("/rest/v1/posts?slug=in.")) return json(200, [{ slug: "d", title: "Article D" }]);
  return json(404, {});
};

const { xpArticle, xpClaim } = await import("../src/background/xp");

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  store.sanitySession = { email: "w@x.com", accessToken: "at", refreshToken: "rt", expiresAt: Date.now() + 3_600_000 };
  server = { started: false, earned: false, awardedAt: "", claim: "awarded", balance: 100 };
  calls = [];
});

describe("reading XP", () => {
  test("an XP article starts Sanity's timer and says how much it pays", async () => {
    const r = await xpArticle("how-to-research-a-literary-agent");
    expect(r).toEqual({ kind: "reading", xp: 25, balance: 75 });
    expect(server.started).toBe(true);
  });
  test("an article already earned, or one that pays nothing, shows no card", async () => {
    server.earned = true;
    expect((await xpArticle("c")).kind).toBe("earned");
    expect((await xpArticle("not-xp")).kind).toBe("none");
  });
  test("signed out, switched off, or a strange address: nothing is asked", async () => {
    delete store.sanitySession;
    expect((await xpArticle("a")).kind).toBe("none");
    store.sanitySession = { email: "w@x.com", accessToken: "at", refreshToken: "rt", expiresAt: Date.now() + 3_600_000 };
    store.settings = { readingXp: false };
    expect((await xpArticle("a")).kind).toBe("none");
    store.settings = {};
    expect((await xpArticle("../../etc")).kind).toBe("none");
    expect(calls.length).toBe(0);
  });
  test("claiming: +25, the new total, articles read and the next one to read", async () => {
    const r = await xpClaim("c");
    expect(r).toEqual({ status: "awarded", xp: 25, balance: 100, read: 3, total: 4, next: { slug: "d", title: "Article D" } });
  });
  test("claimed by the website a moment ago still shows +25; earned long ago doesn't", async () => {
    server.claim = "already";
    server.awardedAt = new Date().toISOString();
    expect((await xpClaim("c")).status).toBe("awarded");
    server.awardedAt = "2026-01-01T00:00:00Z";
    expect((await xpClaim("c")).status).toBe("already");
  });
  test("too soon and the daily cap are passed on as they are", async () => {
    server.claim = "too_soon";
    expect((await xpClaim("c")).status).toBe("too_soon");
    server.claim = "daily_cap";
    expect((await xpClaim("c")).status).toBe("daily_cap");
  });
});
