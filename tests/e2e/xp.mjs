// Reading XP on Sanity's blog, end to end: Sanity's site and server are faked with routes.
// Build first with a fake server address: SANITY_SUPABASE_URL=https://sb.test SANITY_SUPABASE_KEY=k bun scripts/build.ts
// Takes a little over a minute: the card waits for the real one-minute reading time.
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = join(root, "dist");
const shots = join(root, "tests/e2e/screenshots");
mkdirSync(shots, { recursive: true });
let failures = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✗ ${name}\n      ${String(e.message ?? e).split("\n")[0]}`);
  }
};
const assert = (c, m) => {
  if (!c) throw new Error(m);
};

const article = `<!doctype html><html><body style="margin:0;font-family:sans-serif"><main><div class="o5-article">
<h1>How to research a literary agent</h1>${"<p>Paragraph of the article.</p>".repeat(120)}</div></main></body></html>`;
const claims = [];
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bs-xp-")), {
  headless: true,
  channel: "chromium",
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  viewport: { width: 1280, height: 800 },
  serviceWorkers: "allow",
});
await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  const json = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body), headers: { "access-control-allow-origin": "*" } });
  if (url.hostname === "sanityquery.com") return route.fulfill({ contentType: "text/html", body: article });
  if (url.hostname === "sb.test") {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname.endsWith("/rpc/start_article_read")) return json([{ xp: 25, earned: false }]);
    if (url.pathname.endsWith("/rpc/get_xp_balance")) return json(75);
    if (url.pathname.endsWith("/rpc/claim_article_xp")) {
      claims.push(Date.now());
      return json([{ status: "awarded", xp: 25, balance: 100 }]);
    }
    if (url.pathname.endsWith("/xp_articles") && url.search.includes("active")) return json([{ slug: "how-to-research-a-literary-agent" }, { slug: "7-jobs" }]);
    if (url.pathname.endsWith("/article_reads")) return json([]);
    if (url.pathname.endsWith("/posts")) return json([{ slug: "7-jobs", title: "7 jobs you can get with zero experience" }]);
    return json([]);
  }
  return route.abort();
});
let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent("serviceworker");
await new Promise((r) => setTimeout(r, 1000));
for (const p of context.pages()) if (p.url().includes("options.html")) await p.close();
await sw.evaluate(() =>
  chrome.storage.local.set({ sanitySession: { email: "w@x.com", accessToken: "at", refreshToken: "rt", expiresAt: Date.now() + 3_600_000 } }),
);

const page = await context.newPage();
const opened = Date.now();
await page.goto("https://sanityquery.com/blog/how-to-research-a-literary-agent");
// The card is in a closed shadow root, so read what it says through Chrome's accessibility tree.
const cdp = await context.newCDPSession(page);
const screenText = async () => {
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  return nodes.map((n) => n.name?.value ?? "").join(" | ");
};

await check("an XP article shows 'This article earns 25 XP'", async () => {
  await page.waitForTimeout(2500);
  const all = await screenText();
  assert(all.includes("This article earns 25 XP"), "card not shown");
  await page.screenshot({ path: join(shots, "xp-reading.png") });
});

await check("no XP is asked for before a minute and 60% read", async () => {
  await page.waitForTimeout(3000);
  assert(claims.length === 0, "claimed too early");
});

await check("after a minute and reading most of it, Sanity gives +25 XP", async () => {
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(800);
  await page.mouse.wheel(0, 2000);
  const wait = Math.max(0, opened + 64_000 - Date.now());
  await page.waitForTimeout(wait + 2000);
  assert(claims.length >= 1 && claims[0] - opened >= 60_000, "not claimed after a minute");
  const all = await screenText();
  assert(all.includes("+25 XP") && all.includes("100 XP"), "+25 card not shown");
  assert(all.includes("Next article"), "no next article");
  const badge = await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ url: "https://sanityquery.com/*" });
    return chrome.action.getBadgeText({ tabId: t.id });
  });
  assert(badge === "+25", `badge is "${badge}"`);
  await page.screenshot({ path: join(shots, "xp-earned.png") });
});

await check("a page that isn't an article shows nothing", async () => {
  await page.goto("https://sanityquery.com/pricing");
  await page.waitForTimeout(2000);
  const all = await screenText();
  assert(!all.includes("READING XP"), "card on a non-article page");
});

await context.close();
console.log(failures ? `\n${failures} reading XP check(s) failed` : "\nAll reading XP checks passed");
process.exit(failures ? 1 : 0);
