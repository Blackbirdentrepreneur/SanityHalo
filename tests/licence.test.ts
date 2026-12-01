import { beforeEach, describe, expect, test } from "bun:test";

// A stand-in for chrome.storage.local and for Sanity's server (Supabase auth + RPC).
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

let tier = "pro";
let sent: { url: string; body: string; auth?: string }[] = [];
(globalThis as any).fetch = async (url: string, init: RequestInit) => {
  const h = init.headers as Record<string, string>;
  sent.push({ url, body: String(init.body ?? ""), auth: h.authorization });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  if (url.includes("grant_type=password")) {
    const b = JSON.parse(String(init.body));
    return b.password === "right" ? json(200, { access_token: "at1", refresh_token: "rt1", expires_in: 3600, user: { email: b.email } }) : json(400, { error_description: "Invalid login credentials" });
  }
  if (url.includes("grant_type=refresh_token")) return json(200, { access_token: "at2", refresh_token: "rt2", expires_in: 3600, user: { email: "w@x.com" } });
  if (url.endsWith("/rpc/get_effective_tier")) return h.authorization?.startsWith("Bearer at") ? json(200, tier) : json(401, {});
  if (url.endsWith("/rpc/get_xp_balance")) return json(200, 75);
  if (url.endsWith("/auth/v1/logout")) return new Response(null, { status: 204 });
  return json(404, {});
};

const { signIn, signOut, checkAccount, membership } = await import("../src/background/licence");
const { getSettings } = await import("../src/shared/storage");

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  sent = [];
  tier = "pro";
});

describe("Sanity Pro", () => {
  test("a Pro account turns the Pro features on, with plan and XP", async () => {
    const s = await signIn("w@x.com", "right");
    expect(s.plan).toBe("pro");
    expect(s.xp).toBe(75);
    expect((await getSettings()).member).toBe(true);
    expect((await membership()).active).toBe(true);
  });
  test("a Free account leaves them off", async () => {
    tier = "free";
    const s = await signIn("w@x.com", "right");
    expect(s.plan).toBe("free");
    expect((await getSettings()).member).toBe(false);
  });
  test("a wrong password says so and stores nothing", async () => {
    const s = await signIn("w@x.com", "wrong");
    expect(s.problem).toContain("don't match");
    expect(store.sanitySession).toBeUndefined();
  });
  test("the password is sent only to the sign-in, never stored", async () => {
    await signIn("w@x.com", "right");
    expect(JSON.stringify(store)).not.toContain("right");
    expect(sent.filter((r) => r.body.includes("right")).every((r) => r.url.includes("grant_type=password"))).toBe(true);
  });
  test("an expired session is renewed before asking for the plan", async () => {
    await signIn("w@x.com", "right");
    (store.sanitySession as any).expiresAt = Date.now() - 1000;
    await checkAccount();
    expect(sent.some((r) => r.url.includes("grant_type=refresh_token"))).toBe(true);
    expect(sent.at(-2)?.auth).toBe("Bearer at2");
  });
  test("downgrading to Free turns the Pro features off at the next check", async () => {
    await signIn("w@x.com", "right");
    tier = "free";
    await checkAccount();
    expect((await getSettings()).member).toBe(false);
  });
  test("signing out forgets the session and turns Pro off", async () => {
    await signIn("w@x.com", "right");
    await signOut();
    expect(store.sanitySession).toBeUndefined();
    expect((await getSettings()).member).toBe(false);
  });
});
