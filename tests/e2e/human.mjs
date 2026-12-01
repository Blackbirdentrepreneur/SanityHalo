// The Touch ID check, end to end in Chrome, with Chrome's virtual authenticator standing in for Touch ID.
// Run after a build: bun run build && node tests/e2e/human.mjs
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../../dist");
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

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "bs-human-")), {
  headless: true,
  channel: "chromium",
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent("serviceworker");
const extId = new URL(sw.url()).host;
await new Promise((r) => setTimeout(r, 1000));
const settings = () => sw.evaluate(async () => (await chrome.storage.local.get("settings")).settings ?? {});

/** Give a page a virtual "Touch ID" (optionally holding an existing passkey). */
async function touchId(page, credential, verified = true) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: verified, automaticPresenceSimulation: true },
  });
  if (credential) await cdp.send("WebAuthn.addCredential", { authenticatorId, credential });
  return { cdp, authenticatorId };
}

const opts = await context.newPage();
await opts.goto(`chrome-extension://${extId}/options.html#protection`);
const { cdp, authenticatorId } = await touchId(opts);

await check("turning on 'Ask for Touch ID' makes a passkey and saves its public key", async () => {
  await opts.getByRole("switch", { name: "Ask for Touch ID" }).click();
  await opts.waitForTimeout(1500);
  const s = await settings();
  assert(s.humanCheck === true, "check not on");
  const key = await sw.evaluate(async () => (await chrome.storage.local.get("humanKey")).humanKey);
  assert(key?.credentialId && key?.publicKey, "no key saved");
});
const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });

/** Click something that needs a check, then answer in the confirm window: "touch" or "cancel". */
async function confirmWith(action, how) {
  const opened = context.waitForEvent("page", { predicate: (p) => p.url().includes("confirm.html"), timeout: 10000 });
  await action();
  const win = await opened;
  await win.waitForLoadState();
  if (how === "touch") {
    const closed = win.waitForEvent("close", { timeout: 15000 });
    await touchId(win, credentials[0]);
    // Ask again now that the window has its "Touch ID" (the first try may already have gone through).
    await win.reload().catch(() => {});
    await closed;
  } else {
    // While Chrome's own passkey prompt is up the page can't be clicked; a failed Touch ID ends it.
    await touchId(win, credentials[0], false);
    await win.reload().catch(() => {});
    await win.getByText("Not confirmed").waitFor({ timeout: 10000 });
    const closed = win.waitForEvent("close", { timeout: 10000 });
    await win.getByRole("button", { name: "Cancel" }).click();
    await closed;
  }
  await opts.waitForTimeout(800);
}

await check("lowering protection waits for Touch ID, then applies", async () => {
  await confirmWith(() => opts.getByRole("switch", { name: "Files you upload" }).click(), "touch");
  assert((await settings()).checkUploads === false, "change not applied after Touch ID");
});

await check("cancelling leaves the setting as it was", async () => {
  await confirmWith(() => opts.getByRole("switch", { name: "Financial data" }).click(), "cancel");
  assert((await settings()).groups.financial === true, "change applied without Touch ID");
  assert((await opts.getByRole("switch", { name: "Financial data" }).getAttribute("aria-checked")) === "true", "switch shows off");
});

await check("raising protection needs no check", async () => {
  await opts.getByRole("switch", { name: "Files you upload" }).click();
  await opts.waitForTimeout(500);
  assert((await settings()).checkUploads === true, "not applied");
});

await check("a made-up 'yes' is refused", async () => {
  const pendingOk = opts.evaluate(() => chrome.runtime.sendMessage({ type: "updateSettings", patch: { checkUploads: false } }));
  const win = await context.waitForEvent("page", { predicate: (p) => p.url().includes("confirm.html"), timeout: 10000 });
  const id = new URL(win.url()).searchParams.get("id");
  const forged = await opts.evaluate(
    (id) =>
      chrome.runtime.sendMessage({
        type: "humanAssertion",
        id,
        assertion: { credentialId: "x", clientDataJSON: "e30", authenticatorData: "AAAA", signature: "AAAA" },
      }),
    id,
  );
  assert(forged?.ok === false, "forged assertion accepted");
  await opts.evaluate((id) => chrome.runtime.sendMessage({ type: "humanCancel", id }), id);
  const r = await pendingOk;
  assert(r?.ok === false && (await settings()).checkUploads === true, "change applied");
});

await check("private words stay hidden until confirmed", async () => {
  await opts.goto(`chrome-extension://${extId}/options.html#words`);
  await opts.waitForTimeout(300);
  assert((await opts.locator("textarea").count()) === 0, "words visible while locked");
  await confirmWith(() => opts.getByRole("button", { name: "Show words" }).click(), "touch");
  assert((await opts.locator("textarea").count()) === 1, "words not shown after Touch ID");
});

await check("websites can't change settings", async () => {
  const page = await context.newPage();
  await page.route("https://chatgpt.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<p>hi</p>" }));
  await page.goto("https://chatgpt.com/");
  // Content scripts are the only website-side code that can message the worker; ask through one.
  const r = await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ url: "https://chatgpt.com/*" });
    const res = await chrome.scripting.executeScript({
      target: { tabId: t.id },
      func: () => chrome.runtime.sendMessage({ type: "updateSettings", patch: { humanCheck: false } }),
    });
    return res[0]?.result;
  });
  assert(!r?.ok && (await settings()).humanCheck === true, "a content script changed settings");
});

await context.close();
console.log(failures ? `\n${failures} Touch ID check(s) failed` : "\nAll Touch ID checks passed");
process.exit(failures ? 1 : 0);
