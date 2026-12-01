// End-to-end check: loads dist/ into Chromium and drives fake AI and shop pages.
// All network is answered locally by Playwright routes, so this runs offline.
// Run: bun run test:e2e   (needs `npx playwright install chromium` once)
import { chromium } from "playwright";
import http from "node:http";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = join(root, "dist");
const shots = join(root, "tests/e2e/screenshots");
mkdirSync(shots, { recursive: true });

let failures = 0;
const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    results.push(`  ✗ ${name}\n      ${String(e.message ?? e).split("\n")[0]}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const CHAT_PAGE = `<!doctype html><html><head><title>ChatGPT</title></head><body>
<main><div id="log"></div>
<form id="f" onsubmit="return false"><textarea id="prompt-textarea" rows="4" cols="60"></textarea>
<button data-testid="send-button" type="button" id="send">Send</button>
<input type="file" id="upload" multiple><button type="button" id="attach">Attach</button><shadow-picker id="sp"></shadow-picker><div id="dropzone" style="width:300px;height:80px;border:1px dashed #999">Drop files</div></form></main>
<script>
  window.sent = [];
  window.uploaded = [];
  document.getElementById('upload').addEventListener('change', (e) => { for (const f of e.target.files) window.uploaded.push(f.name); });
  // Like ChatGPT: a picker that is never added to the page.
  document.getElementById('attach').addEventListener('click', () => {
    const i = document.createElement('input'); i.type = 'file';
    i.onchange = () => { for (const f of i.files) window.uploaded.push('detached:' + f.name); };
    i.click();
  });
  // A picker inside a web component's shadow DOM.
  customElements.define('shadow-picker', class extends HTMLElement {
    connectedCallback() {
      const r = this.attachShadow({ mode: 'open' });
      r.innerHTML = '<input type="file" id="inner">';
      r.getElementById('inner').addEventListener('change', (e) => { for (const f of e.target.files) window.uploaded.push('shadow:' + f.name); });
    }
  });
  const dz = document.getElementById('dropzone');
  dz.addEventListener('dragover', (e) => e.preventDefault());
  dz.addEventListener('drop', (e) => { e.preventDefault(); for (const f of e.dataTransfer.files) window.uploaded.push('drop:' + f.name); });
  const ta = document.getElementById('prompt-textarea');
  function send(){ if(!ta.value.trim()) return; window.sent.push(ta.value); ta.value=''; }
  document.getElementById('send').addEventListener('click', send);
  ta.addEventListener('keydown', e => { if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); send(); } });
</script></body></html>`;

// A rich-text composer (contenteditable), like Claude's and Gemini's.
const RICH_PAGE = `<!doctype html><html><body>
<div class="ProseMirror" contenteditable="true" style="border:1px solid #999;min-height:60px;width:500px"></div>
<button aria-label="Send message" id="send">Send</button>
<script>
  window.sent = [];
  const ed = document.querySelector('.ProseMirror');
  function send(){ const t = ed.innerText.trim(); if(!t) return; window.sent.push(t); ed.innerHTML=''; }
  document.getElementById('send').addEventListener('click', send);
  ed.addEventListener('keydown', e => { if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); send(); } });
</script></body></html>`;

const shopPage = (policyHref) => `<!doctype html><html lang="en"><head><title>Shop</title>
<script src="https://widget.intercom.io/widget/abc123"></script></head>
<body><h1>A shop</h1><p>Welcome.</p><footer><a href="${policyHref}">Privacy Policy</a> · <a href="/terms">Terms of Service</a></footer></body></html>`;

const POLICY_TRAINS = `<!doctype html><html lang="en"><head><title>Privacy Policy</title></head><body><main>
<h1>Privacy Policy</h1>
<p>This privacy policy explains how we collect, use, and share information about you when you use our website and services, and the choices that you have.</p>
<p>We may use the content you post, such as reviews and messages, to train our artificial intelligence models and improve our services for all of our customers.</p>
<p>You can opt out of AI training at any time in your <a href="/account/ai">account settings</a>, and we will stop using your new content for that purpose.</p>
<p>We share your shipping address with delivery partners so that they can bring your order to you, and with our payment processor to bill you.</p>
<p>We keep your information for as long as your account is open and for a reasonable time afterwards to meet our legal obligations and resolve any disputes.</p>
</main></body></html>`;

const POLICY_SILENT = `<!doctype html><html lang="en"><head><title>Privacy</title></head><body><main>
<h1>Privacy</h1>
<p>This privacy policy explains how we collect, use, and share information about you when you use our website and services, and the choices that you have about it.</p>
<p>We share your shipping address with delivery partners so that they can bring your order to you, and with our payment processor so that we can bill you for it.</p>
<p>We keep your information for as long as your account is open and for a reasonable time afterwards to meet our legal obligations and resolve any disputes.</p>
<p>You can ask us for a copy of your information, ask us to correct it, or ask us to delete it by writing to our support team from the email on your account.</p>
</main></body></html>`;

// A policy that only exists after JavaScript runs (like many single-page apps).
const JS_POLICY = `<!doctype html><html lang="en"><head><title>Privacy Policy</title></head><body><div id="app"></div>
<script>setTimeout(() => { document.getElementById('app').innerHTML = ${JSON.stringify(POLICY_TRAINS.replace(/^[\s\S]*<main>|<\/main>[\s\S]*$/g, ""))}; }, 300);</script></body></html>`;

// A policy fetched by the page's script at runtime: nothing readable in the HTML or its data.
const RUNTIME_POLICY = `<!doctype html><html lang="en"><head><title>Privacy Policy</title></head><body><div id="app">Loading…</div>
<script>fetch('/policy-body').then(r => r.text()).then(t => setTimeout(() => { document.getElementById('app').innerHTML = t; }, 500));</script></body></html>`;

const MANUSCRIPT =
  "The lighthouse at Corran Point had not been lit in forty years, but on the night Mara arrived it burned like a second moon. " +
  "She stood on the ferry rail with her brother and counted the beats of the lamp, one, two, three, as if it were a heart. " +
  "Nobody in the village would say who had climbed the stairs, and nobody would say who had paid for the oil.";

const shopE = http.createServer((req, res) => {
  const body =
    req.url === "/" ? shopPage("/privacy").replace(/<script src[^>]*><\/script>/, "")
    : req.url === "/privacy" ? RUNTIME_POLICY
    : req.url === "/policy-body" ? POLICY_TRAINS.replace(/^[\s\S]*<main>|<\/main>[\s\S]*$/g, "")
    : null;
  res.writeHead(body === null ? 404 : 200, { "content-type": "text/html; charset=utf-8" });
  res.end(body ?? "");
});
await new Promise((r) => shopE.listen(8765, "127.0.0.1", r));

const userData = mkdtempSync(join(tmpdir(), "shield-e2e-"));
const context = await chromium.launchPersistentContext(userData, {
  headless: true,
  channel: "chromium",
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--host-resolver-rules=MAP shop-e.test 127.0.0.1:8765"],
  viewport: { width: 1200, height: 800 },
});

const intercomHits = [];
await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (!url.protocol.startsWith("http")) return route.continue();
  if (url.hostname === "chatgpt.com") return route.fulfill({ contentType: "text/html", body: CHAT_PAGE });
  if (url.hostname === "claude.ai") return route.fulfill({ contentType: "text/html", body: RICH_PAGE });
  if (url.hostname.endsWith("intercom.io")) {
    intercomHits.push(url.href);
    return route.fulfill({ contentType: "application/javascript", body: "window.__intercom = true;" });
  }
  // shop-e is served by a real local server (below): tabs opened by the extension can load before
  // Playwright's routes attach to them.
  if (url.hostname === "shop-e.test") return route.continue();
  if (url.hostname === "shop-c.test") {
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: shopPage("/legal/privacy").replace(/<script src[^>]*><\/script>/, "") + '<a href="/r/LegalAdviceUK/comments/1/gas">Legal advice thread about gas</a>' });
    if (url.pathname === "/legal/privacy") return route.fulfill({ contentType: "text/html", body: JS_POLICY });
    return route.fulfill({ status: 404, body: "" });
  }
  // Like Twitch: the site is shop-f.tv, its privacy notice lives on legal.shop-f.com, and only its
  // website disclaimer mentions AI.
  if (url.hostname === "shop-f.tv" && url.pathname === "/") return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><title>F</title></head><body><h1>F</h1><footer><a href="https://legal.shop-f.com/legal/privacy-notice/">Privacy Notice</a> <a href="/disclaimer">Website Disclaimer</a></footer></body></html>` });
  if (url.hostname === "shop-f.tv" && url.pathname === "/disclaimer") return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><title>Disclaimer</title></head><body><main><h1>Website Disclaimer</h1><p>${"This website is provided as is and the information on it is general in nature. ".repeat(8)}</p><p>We may use the content you post on this website to train our artificial intelligence models.</p></main></body></html>` });
  if (url.hostname === "legal.shop-f.com") return route.fulfill({ contentType: "text/html", body: POLICY_SILENT });
  if (url.hostname === "shop-d.test") {
    // A site with a policy that doesn't involve AI and no AI widget: the swan's green check.
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: shopPage("/privacy").replace(/<script src[^>]*><\/script>/, "") });
    if (url.pathname === "/privacy") return route.fulfill({ contentType: "text/html", body: POLICY_SILENT });
    return route.fulfill({ status: 404, body: "" });
  }
  if (url.hostname === "shop-a.test" || url.hostname === "shop-b.test") {
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: shopPage("/privacy") });
    if (url.pathname === "/privacy") return route.fulfill({ contentType: "text/html", body: url.hostname === "shop-a.test" ? POLICY_TRAINS : POLICY_SILENT });
    if (url.pathname === "/terms") return route.fulfill({ status: 404, body: "" });
  }
  return route.abort();
});

let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent("serviceworker");
const extId = new URL(sw.url()).host;
await new Promise((r) => setTimeout(r, 1500)); // let onInstalled finish

const setSettings = (patch) =>
  sw.evaluate(async (p) => {
    const cur = (await chrome.storage.local.get("settings")).settings ?? {};
    await chrome.storage.local.set({ settings: { ...cur, ...p } });
  }, patch);

// ------------------------------------------------------------------ Layer 1
const chat = await context.newPage();
await chat.goto("https://chatgpt.com/c/1");
await chat.waitForTimeout(500);
const sent = () => chat.evaluate(() => window.sent.slice());
const composer = () => chat.locator("#prompt-textarea").inputValue();
const dialogOpen = () => chat.evaluate(() => !!document.querySelector("sanity-shield-ui"));
const paste = (text) =>
  chat.evaluate((t) => {
    const ta = document.getElementById("prompt-textarea");
    ta.focus();
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);

await check("clean text sends normally", async () => {
  await chat.locator("#prompt-textarea").fill("hello there, how are you?");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(200);
  assert((await sent()).join() === "hello there, how are you?", `sent=${JSON.stringify(await sent())}`);
});

await check("warn: a card number stops the send and Cancel keeps the text", async () => {
  await chat.locator("#prompt-textarea").fill("my card is 4111 1111 1111 1111 thanks");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  assert((await sent()).length === 1, "should not have sent");
  assert(await dialogOpen(), "dialog should be open");
  await chat.screenshot({ path: join(shots, "warn-dialog.png") });
  await chat.keyboard.press("Escape");
  await chat.waitForTimeout(100);
  assert((await composer()) === "my card is 4111 1111 1111 1111 thanks", "composer kept");
  assert((await sent()).length === 1, "still not sent");
});

await check("warn: Redact swaps the card for [CARD] and sends", async () => {
  await chat.locator("#prompt-textarea").focus();
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  await chat.keyboard.press("Shift+Tab"); // Cancel -> Redact
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(400);
  const s = await sent();
  assert(s[1] === "my card is [CARD] thanks", `sent=${JSON.stringify(s)}`);
});

await check("warn: clicking the send button is checked too, and Send anyway sends as typed", async () => {
  await chat.locator("#prompt-textarea").fill("reach me at jane@example.com");
  await chat.click("#send");
  await chat.waitForTimeout(300);
  assert((await sent()).length === 2, "click should be stopped");
  await chat.keyboard.press("Shift+Tab");
  await chat.keyboard.press("Shift+Tab"); // -> Send anyway
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  const s = await sent();
  assert(s[2] === "reach me at jane@example.com", `sent=${JSON.stringify(s)}`);
});

await check("warn: paste of an API key is held; Paste anyway inserts it", async () => {
  await chat.locator("#prompt-textarea").fill("");
  await paste("debug this: sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD");
  await chat.waitForTimeout(300);
  assert((await composer()) === "", "paste should be held");
  await chat.keyboard.press("Shift+Tab");
  await chat.keyboard.press("Shift+Tab");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  assert((await composer()).includes("sk-proj-"), `composer=${await composer()}`);
  await chat.locator("#prompt-textarea").fill("");
});

const uploaded = () => chat.evaluate(() => window.uploaded.slice());
const logs = [];
chat.on("console", (m) => logs.push(m.text()));
const fx = (n) => join(root, "tests/fixtures", n);

await check("upload: a PDF with a card number is held; Don't upload clears it", async () => {
  await chat.setInputFiles("#upload", fx("statement.pdf"));
  await chat.waitForTimeout(800);
  assert((await uploaded()).length === 0, `site got ${await uploaded()}`);
  assert(await dialogOpen(), "dialog should open");
  await chat.screenshot({ path: join(shots, "upload-dialog.png") });
  await chat.keyboard.press("Enter"); // focus is on Don't upload
  await chat.waitForTimeout(200);
  assert((await chat.evaluate(() => document.getElementById("upload").files.length)) === 0, "input cleared");
  assert((await uploaded()).length === 0, "still not uploaded");
});

await check("upload: Upload anyway hands the same file to the site", async () => {
  await chat.setInputFiles("#upload", fx("cards.xlsx"));
  await chat.waitForTimeout(800);
  await chat.keyboard.press("Shift+Tab");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  assert((await uploaded()).join() === "cards.xlsx", `uploaded=${await uploaded()}`);
});

await check("upload: a clean file goes straight through", async () => {
  await chat.setInputFiles("#upload", { name: "recipe.txt", mimeType: "text/plain", buffer: Buffer.from("Two cups of flour and a pinch of salt. Bake for twenty minutes.") });
  await chat.waitForTimeout(600);
  assert((await uploaded()).includes("recipe.txt"), `uploaded=${await uploaded()}`);
});

await check("upload: a picker that isn't on the page (like ChatGPT's) is checked", async () => {
  const [chooser] = await Promise.all([chat.waitForEvent("filechooser"), chat.click("#attach")]);
  await chooser.setFiles(fx("statement.pdf"));
  await chat.waitForTimeout(800);
  assert(!(await uploaded()).some((u) => u.startsWith("detached:")), `uploaded=${await uploaded()}`);
  await chat.keyboard.press("Shift+Tab");
  await chat.keyboard.press("Enter"); // Upload anyway
  await chat.waitForTimeout(300);
  assert((await uploaded()).includes("detached:statement.pdf"), `uploaded=${await uploaded()}`);
});

await check("upload: a picker inside shadow DOM is checked", async () => {
  await chat.locator("shadow-picker input").setInputFiles({ name: "contacts.csv", mimeType: "text/csv", buffer: Buffer.from("name,email,card\nRita,rita.k@example.net,5555 5555 5555 4444\n") });
  await chat.waitForTimeout(800);
  assert(!(await uploaded()).some((u) => u.startsWith("shadow:")), `uploaded=${await uploaded()}`);
  await chat.keyboard.press("Enter"); // Don't upload
  await chat.waitForTimeout(200);
  assert(!(await uploaded()).some((u) => u.startsWith("shadow:")), "cancelled");
});

await check("upload: dropped files are checked too", async () => {
  await chat.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["Send the key AKIAIOSFODNN7EXAMPLE to Sam"], "keys.txt", { type: "text/plain" }));
    document.getElementById("dropzone").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await chat.waitForTimeout(600);
  assert(!(await uploaded()).includes("drop:keys.txt"), `held? uploaded=${await uploaded()} logs=${logs.join(" | ")}`);
  await chat.keyboard.press("Shift+Tab");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  assert((await uploaded()).includes("drop:keys.txt"), `uploaded=${await uploaded()}`);
});

await check("block: send stops silently with a badge, no dialog", async () => {
  await setSettings({ mode: "block" });
  await chat.waitForTimeout(300);
  await chat.locator("#prompt-textarea").fill("IBAN GB82 WEST 1234 5698 7654 32");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  assert((await sent()).length === 3, "should not send");
  assert((await composer()).startsWith("IBAN"), "composer kept");
  await chat.screenshot({ path: join(shots, "block-badge.png") });
  await chat.locator("#prompt-textarea").fill("");
});

await check("redact: paste is cleaned automatically", async () => {
  await setSettings({ mode: "redact" });
  await chat.waitForTimeout(300);
  await paste("call me on +1 415-555-0132 tomorrow");
  await chat.waitForTimeout(300);
  assert((await composer()) === "call me on [PHONE] tomorrow", `composer=${await composer()}`);
  await chat.locator("#prompt-textarea").fill("");
});

await check("manuscript: registered in settings, pasted passage triggers warn even in redact mode", async () => {
  const opts = await context.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html#manuscripts`);
  await opts.getByLabel("Manuscript title").first().fill("Luminary");
  await opts.locator("textarea").fill(MANUSCRIPT);
  await opts.getByRole("button", { name: "Protect this manuscript" }).click();
  await opts.getByText("words · added").waitFor({ timeout: 5000 });
  await opts.screenshot({ path: join(shots, "options-manuscripts.png"), fullPage: true });
  const stored = await sw.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    return JSON.stringify(all);
  });
  assert(!stored.includes("Corran Point"), "manuscript text must not be stored");
  await opts.close();
  await chat.bringToFront();
  await chat.waitForTimeout(400);
  await paste("Can you tighten this? The lighthouse at Corran Point had not been lit in forty years, but on the night Mara arrived it burned like a second moon.");
  await chat.waitForTimeout(500);
  assert(await dialogOpen(), "manuscript dialog should open (redact mode falls back to warn)");
  await chat.screenshot({ path: join(shots, "manuscript-dialog.png") });
  // actions: Paste anyway, Remove matching passages, Remove whole excerpt, Cancel. Default style "whole" is the outline button next to Cancel.
  await chat.keyboard.press("Shift+Tab");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(300);
  const v = await composer();
  assert(v.startsWith("Can you tighten this?") && v.includes("[MANUSCRIPT: Luminary]") && !v.includes("Corran"), `composer=${v}`);
  await chat.locator("#prompt-textarea").fill("");
  await setSettings({ mode: "warn" });
});

await check("rich editor: Redact replaces text in a contenteditable composer and sends", async () => {
  const rich = await context.newPage();
  await rich.goto("https://claude.ai/new");
  await rich.waitForTimeout(500);
  await rich.click(".ProseMirror");
  await rich.keyboard.type("my key is AKIAIOSFODNN7EXAMPLE ok");
  await rich.keyboard.press("Enter");
  await rich.waitForTimeout(300);
  assert((await rich.evaluate(() => window.sent.length)) === 0, "should hold");
  await rich.keyboard.press("Shift+Tab");
  await rich.keyboard.press("Enter");
  await rich.waitForTimeout(500);
  const s = await rich.evaluate(() => window.sent);
  assert(s[0] === "my key is [API_KEY] ok", `sent=${JSON.stringify(s)}`);
  await rich.close();
});

// ------------------------------------------------------------------ Layer 2 + 3
const tabStateFor = (url) =>
  sw.evaluate(async (u) => {
    const [t] = await chrome.tabs.query({ url: u });
    if (!t) return null;
    return (await chrome.storage.session.get(`tab:${t.id}`))[`tab:${t.id}`] ?? null;
  }, url);

const shopA = await context.newPage();
intercomHits.length = 0;
await shopA.goto("https://shop-a.test/");
await shopA.waitForTimeout(3500);

await check("layer 2: intercom is blocked by default", async () => {
  const loaded = await shopA.evaluate(() => !!window.__intercom);
  assert(!loaded && intercomHits.length === 0, `loaded=${loaded} hits=${intercomHits.length}`);
});

await check("layer 2 + 3: tab report lists the widget; auto-scan quotes the training clause", async () => {
  const st = await tabStateFor("https://shop-a.test/");
  assert(st?.report?.services?.[0]?.id === "intercom" && st.report.services[0].blocked, `report=${JSON.stringify(st?.report)}`);
  const cats = (st?.verdict?.flags ?? []).map((f) => f.category);
  assert(cats.includes("trains_ai") && cats.includes("opt_out"), `flags=${JSON.stringify(st?.verdict)}`);
  assert(st.verdict.optOutUrl === "https://shop-a.test/account/ai", `optOut=${st.verdict.optOutUrl}`);
  assert(!st.mismatch, "no says-vs-does when the policy mentions AI");
});

const shopB = await context.newPage();
await shopB.goto("https://shop-b.test/");
await shopB.waitForTimeout(3500);
await check("says vs does: silent policy + AI widget shows a notice once", async () => {
  const st = await tabStateFor("https://shop-b.test/");
  assert(st?.mismatch?.services?.length === 1, `state=${JSON.stringify(st)}`);
  assert(await shopB.evaluate(() => !!document.querySelector("sanity-shield-ui")), "notice should show");
  await shopB.screenshot({ path: join(shots, "says-vs-does.png") });
});

await check("policy carried in page data: read in the background, no extra tab; forum links ignored", async () => {
  const before = context.pages().length;
  const shopC = await context.newPage();
  await shopC.goto("https://shop-c.test/");
  await shopC.waitForTimeout(3500);
  const st = await tabStateFor("https://shop-c.test/");
  assert(!st?.verdict?.problem && st.verdict.flags.some((f) => f.category === "trains_ai"), `verdict=${JSON.stringify(st?.verdict)}`);
  assert(st.verdict.policies.every((p) => !p.url.includes("/r/")), `links=${JSON.stringify(st.verdict.policies)}`);
  assert(context.pages().length === before + 1, "no reading tab should open");
  await shopC.close();
});

await check("policy drawn at runtime (background fetch fails): Shield reads it in a background tab, closes it and tells you", async () => {
  const shopEPage = await context.newPage();
  const opened = [];
  context.on("page", (p) => { opened.push(p); p.on("console", (m) => process.env.DEBUG && console.log("READER:", m.text())); });
  if (process.env.DEBUG) sw.on("console", (m) => console.log("SW:", m.text()));
  await shopEPage.goto("http://shop-e.test/");
  await shopEPage.waitForTimeout(25000);
  const v = await sw.evaluate(async () => (await chrome.storage.local.get("autoVerdicts")).autoVerdicts["shop-e.test"]);
  const attempts = await sw.evaluate(async () => (await chrome.storage.local.get("policyTabAttempts")).policyTabAttempts);
  assert(!v.problem && v.flags.some((f) => f.category === "trains_ai"), `verdict=${JSON.stringify(v)} opened=${opened.length} urls=${opened.map((p) => p.url())} attempts=${JSON.stringify(attempts)}`);
  // Privacy and Terms links both need the browser here, so up to two reading tabs open, one at a time, and all close.
  assert(opened.length >= 1 && opened.length <= 2 && opened.every((p) => p.isClosed()), `reading tabs opened=${opened.length} closed=${opened.map((p) => p.isClosed())}`);
  assert(await shopEPage.evaluate(() => !!document.querySelector("sanity-shield-ui")), "notice on the original tab");
  await shopEPage.screenshot({ path: join(shots, "policy-read-notice.png") });
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "http://shop-e.test/" }))[0]?.id);
  const popupE = await context.newPage();
  await popupE.setViewportSize({ width: 400, height: 640 });
  await popupE.goto(`chrome-extension://${extId}/popup.html?tabId=${tabId}`);
  await popupE.waitForTimeout(500);
  assert(await popupE.getByText("Trains AI on your content").first().isVisible(), "popup shows the verdict");
  await popupE.close();
  await shopEPage.close();
});

await check("layer 2: allowing a widget on one site lets it load there", async () => {
  await setSettings({ allowedServices: { "shop-a.test": ["intercom"] } });
  await shopA.waitForTimeout(500);
  intercomHits.length = 0;
  await shopA.reload();
  await shopA.waitForTimeout(800);
  assert(await shopA.evaluate(() => !!window.__intercom), "intercom should load on shop-a");
  intercomHits.length = 0;
  await shopB.reload();
  await shopB.waitForTimeout(800);
  assert(!(await shopB.evaluate(() => !!window.__intercom)), "still blocked on shop-b");
});

const uiStateOf = (url) =>
  sw.evaluate(async (u) => {
    const [tab] = await chrome.tabs.query({ url: u });
    return tab ? chrome.tabs.sendMessage(tab.id, { type: "uiState" }).catch(() => "") : "";
  }, url);

/** Polls what the page shows until `want` (a string or a test) appears, collecting every state seen. */
async function watchUi(url, want, ms = 12000) {
  const seen = [];
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const s = await uiStateOf(url);
    if (s && seen[seen.length - 1] !== s) seen.push(s);
    if (typeof want === "function" ? want(s) : s.includes(want)) return seen;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`never saw ${want}; saw ${JSON.stringify(seen)}`);
}

await check("swan: dots while reading, then a red cross, then the summary; once per site in a tab", async () => {
  const p = await context.newPage();
  await p.goto("https://shop-a.test/?swan");
  const seen = await watchUi("https://shop-a.test/?swan", "bar:");
  assert(seen.some((s) => s.includes("peek:loading")), `dots first: ${JSON.stringify(seen)}`);
  assert(seen.some((s) => s.includes("peek:red")), `red cross: ${JSON.stringify(seen)}`);
  assert(seen[seen.length - 1].includes("bar:AI found on Shop-a"), `summary: ${JSON.stringify(seen)}`);
  await p.waitForTimeout(200);
  await p.screenshot({ path: join(shots, "swan-red-bar.png") });
  // Another page of the same site in the same tab: no swan.
  await p.goto("https://shop-a.test/?again");
  await p.waitForTimeout(4000);
  assert(!(await uiStateOf("https://shop-a.test/?again")).includes("peek"), "once per site in a tab");
  await p.close();
});

await check("swan: a green check on a site whose policy doesn't involve AI", async () => {
  const p = await context.newPage();
  await p.goto("https://shop-d.test/");
  const seen = await watchUi("https://shop-d.test/", (s) => s.includes("peek:green") || s.includes("bar:"));
  await p.screenshot({ path: join(shots, "swan-green-check.png") });
  const done = await watchUi("https://shop-d.test/", "bar:");
  assert(seen.some((s) => s.includes("peek:green")), `green: ${JSON.stringify(seen)}`);
  assert(done[done.length - 1].includes("bar:No AI found in"), `summary: ${JSON.stringify(done)}`);
  await p.close();
});

await check("policies on a sister domain (like legal.twitch.com for twitch.tv) and website disclaimers are read", async () => {
  const p = await context.newPage();
  await p.goto("https://shop-f.tv/");
  await watchUi("https://shop-f.tv/", "bar:");
  const st = await tabStateFor("https://shop-f.tv/");
  const urls = st.verdict.policies.map((x) => x.url);
  assert(urls.includes("https://legal.shop-f.com/legal/privacy-notice/"), `sister domain: ${JSON.stringify(st.verdict.policies)}`);
  assert(st.verdict.policies.some((x) => x.kind === "disclaimer"), `disclaimer: ${JSON.stringify(st.verdict.policies)}`);
  assert(st.verdict.flags.some((f) => f.category === "trains_ai" && /disclaimer/.test(f.url)), `flag from the disclaimer: ${JSON.stringify(st.verdict.flags)}`);
  await p.close();
});

await check("swan: not on AI chat sites, and never when turned off", async () => {
  assert(!(await uiStateOf("https://chatgpt.com/c/1")).includes("peek"), "no swan on ChatGPT");
  await setSettings({ pagePeek: "never" });
  const p = await context.newPage();
  await p.goto("https://shop-d.test/?off");
  await p.waitForTimeout(4000);
  assert(!(await uiStateOf("https://shop-d.test/?off")), "no swan when off");
  await setSettings({ pagePeek: "always" });
  await p.close();
});

await check("swan: the dots, close up", async () => {
  const p = await context.newPage();
  await p.goto("https://shop-a.test/?dots");
  await p.waitForTimeout(300);
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ url: "https://shop-a.test/?dots" });
    await chrome.tabs.sendMessage(t.id, { type: "peek", state: "loading" });
  });
  await p.waitForTimeout(250);
  await p.screenshot({ path: join(shots, "swan-loading.png"), clip: { x: 1100, y: 0, width: 100, height: 100 } });
  await p.close();
});

// Popup + options screenshots, light then dark
const popup = await context.newPage();
await popup.setViewportSize({ width: 400, height: 640 });
for (const [name, url] of [["shop-a", "https://shop-a.test/"], ["shop-b", "https://shop-b.test/"], ["chatgpt", "https://chatgpt.com/c/1"]]) {
  const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id, url);
  await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${tabId}`);
  await popup.waitForTimeout(500);
  await popup.screenshot({ path: join(shots, `popup-${name}.png`), fullPage: true });
}
const opts = await context.newPage();
for (const theme of ["light", "dark"]) {
  await setSettings({ theme });
  await popup.waitForTimeout(300);
  for (const [name, url] of [["shop-a", "https://shop-a.test/"], ["chatgpt", "https://chatgpt.com/c/1"]]) {
    const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id, url);
    await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${tabId}`);
    await popup.waitForTimeout(500);
    await popup.screenshot({ path: join(shots, `popup-${name}-${theme}.png`), fullPage: true });
  }
  for (const s of ["welcome", "protection", "policies", "words", "plan"]) {
    await opts.goto(`chrome-extension://${extId}/options.html#${s}`);
    await opts.waitForTimeout(400);
    await opts.screenshot({ path: join(shots, `options-${s}-${theme}.png`), fullPage: true });
  }
  // the page bar and the Warn dialog in this theme
  const bar = await context.newPage();
  await bar.goto("https://shop-a.test/?" + theme);
  await bar.waitForTimeout(300);
  await sw.evaluate(async (u) => {
    const [t] = await chrome.tabs.query({ url: u });
    await chrome.tabs.sendMessage(t.id, { type: "peek", state: "done", tone: "red", site: "shop-a.test", name: "Shop-a", title: "AI found on Shop-a", chips: [{ label: "Trains AI: yes", tone: "red" }, { label: "Shares: not mentioned", tone: "grey" }, { label: "Opt-out: yes", tone: "green" }] });
  }, "https://shop-a.test/?" + theme);
  await bar.waitForTimeout(2600);
  await bar.screenshot({ path: join(shots, `page-bar-${theme}.png`) });
  await bar.close();
  await chat.bringToFront();
  await chat.locator("#prompt-textarea").fill("my card is 4111 1111 1111 1111 thanks");
  await chat.keyboard.press("Enter");
  await chat.waitForTimeout(400);
  await chat.screenshot({ path: join(shots, `warn-dialog-${theme}.png`) });
  await chat.keyboard.press("Escape");
}
await setSettings({ theme: "auto" });

await check("diagnostic report: shows versions and switches, no private data", async () => {
  const p = await context.newPage();
  await p.goto(`chrome-extension://${extId}/options.html#privacy`);
  await p.getByRole("button", { name: "Show report" }).click();
  const text = await p.getByLabel("Diagnostic report").inputValue();
  assert(text.includes("Detector self-test: passed") && text.includes("Version: "), text.slice(0, 300));
  assert(text.includes("manuscripts: 1") && !text.includes("Luminary") && !text.includes("Corran"), "no manuscript names or text");
  await p.screenshot({ path: join(shots, "diagnostic-report.png"), fullPage: true });
  await p.close();
});

await check("no console errors on extension pages", async () => {
  const errs = [];
  const p = await context.newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto(`chrome-extension://${extId}/options.html#sites`);
  await p.waitForTimeout(400);
  await p.goto(`chrome-extension://${extId}/popup.html`);
  await p.waitForTimeout(400);
  assert(errs.length === 0, errs.join(" | "));
});

await context.close();
shopE.close();
console.log(results.join("\n"));
console.log(failures ? `\n${failures} failed` : "\nAll e2e checks passed");
process.exit(failures ? 1 : 0);
