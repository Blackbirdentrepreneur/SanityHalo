// Checks the default install, where Shield has access only to the AI chat sites:
// it must not run on other sites, and the popup must offer "Turn on for all sites" instead of a verdict.
// Run after a normal build: bun run build && node tests/e2e/optin.mjs
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = join(root, "dist");
const shots = join(root, "tests/e2e/screenshots");
mkdirSync(shots, { recursive: true });
const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8"));
if (manifest.host_permissions.includes("https://*/*")) throw new Error("dist was built with --all-sites; run a normal build first");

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

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bs-optin-")), {
  headless: true,
  channel: "chromium",
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  viewport: { width: 1200, height: 800 },
});
await context.route("**/*", (route) => {
  const url = new URL(route.request().url());
  if (!url.protocol.startsWith("http")) return route.continue();
  if (url.hostname === "chatgpt.com") return route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body><textarea id='prompt-textarea'></textarea></body></html>" });
  if (url.hostname === "shop-a.test") return route.fulfill({ contentType: "text/html", body: "<!doctype html><html lang='en'><body><h1>A shop</h1><a href='/privacy'>Privacy Policy</a></body></html>" });
  return route.abort();
});
let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent("serviceworker");
const extId = new URL(sw.url()).host;
await new Promise((r) => setTimeout(r, 1500));
for (const p of context.pages()) if (p.url().includes("options.html")) await p.close();

const answers = (url) =>
  sw.evaluate(async (u) => {
    const [t] = await chrome.tabs.query({ url: u });
    try {
      await chrome.tabs.sendMessage(t.id, { type: "uiState" });
      return true;
    } catch {
      return false;
    }
  }, url);

await check("access at install is only the AI sites and the list server", async () => {
  const all = await sw.evaluate(() => chrome.permissions.contains({ origins: ["https://*/*"] }));
  assert(!all, "has all sites");
  const ai = await sw.evaluate(() => chrome.permissions.contains({ origins: ["https://chatgpt.com/*"] }));
  assert(ai, "no access to chatgpt.com");
});

const shop = await context.newPage();
await shop.goto("https://shop-a.test/");
const chat = await context.newPage();
await chat.goto("https://chatgpt.com/");
await shop.waitForTimeout(1500);

await check("doesn't run on other sites until allowed", async () => {
  assert(!(await answers("https://shop-a.test/")), "page-watch answered on shop-a.test");
});
await check("still runs on AI chat sites", async () => {
  assert(await answers("https://chatgpt.com/"), "page-watch didn't answer on chatgpt.com");
});

await check("popup offers 'Turn on for all sites' instead of a verdict", async () => {
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://shop-a.test/" }))[0]?.id);
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 640 });
  popup.on("console", (m) => console.log("    console:", m.text()));
  popup.on("pageerror", (e) => console.log("    pageerror:", e.message));
  await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${tabId}`);
  await popup.waitForTimeout(500);
  const text = await popup.locator("#root").innerText();
  assert(text.includes("Turn on for all sites"), "no opt-in button: " + text.slice(0, 300).replace(/\n/g, " | "));
  assert(!text.includes("Nothing hidden is watching"), "claims nothing is watching without having looked");
  await popup.screenshot({ path: join(shots, "popup-optin.png") });
  await popup.close();
});

await context.close();
console.log(failures ? `\n${failures} opt-in check(s) failed` : "\nAll opt-in checks passed");
process.exit(failures ? 1 : 0);
