// Reading XP on Sanity's blog (sanityquery.com only, top frame). When an article that pays XP is open,
// a small card shows how close the reader is (a minute on the page, 60% read), then "+25 XP" once Sanity
// has given it. This script makes no network requests: it sends the background worker only the article's
// slug, and the worker asks Sanity (background/xp.ts). Sanity's server decides the XP; this only shows it.
import type { XpArticleInfo, XpClaimResult } from "../background/xp";

const MIN_SECONDS = 60;
const MIN_SCROLL = 0.6;
const PER_MATCH = 50;
const SANITY = "https://sanityquery.com";

type Phase =
  | { kind: "idle" }
  | { kind: "reading"; slug: string; xp: number; balance: number | null; opened: number; scrolled: number; claiming: boolean; tries: number }
  | { kind: "done"; result: XpClaimResult };

let phase: Phase = { kind: "idle" };
let lastPath = "";
let hiddenFor = ""; // slug the reader closed the card on
let host: HTMLElement | null = null;
let root: ShadowRoot | null = null;

async function ask<T>(msg: unknown): Promise<T | undefined> {
  try {
    return (await chrome.runtime.sendMessage(msg)) as T;
  } catch {
    return undefined; // extension reloaded or worker asleep
  }
}

function slugOf(path: string): string | null {
  const m = /^\/blog\/([a-z0-9][a-z0-9-]{0,199})\/?$/.exec(path);
  return m ? m[1] : null;
}

async function onPath(): Promise<void> {
  const slug = slugOf(location.pathname);
  phase = { kind: "idle" };
  render();
  if (!slug) return;
  const info = await ask<XpArticleInfo>({ type: "xpArticle", slug });
  if (slugOf(location.pathname) !== slug || !info || info.kind !== "reading" || !info.xp) return;
  phase = { kind: "reading", slug, xp: info.xp, balance: info.balance ?? null, opened: Date.now(), scrolled: 0, claiming: false, tries: 0 };
  render();
}

function measure(): void {
  if (phase.kind !== "reading") return;
  const article = document.querySelector<HTMLElement>(".o5-article, article");
  let seen: number;
  if (article) {
    const r = article.getBoundingClientRect();
    seen = (innerHeight - r.top) / Math.max(1, r.height);
  } else {
    const d = document.documentElement;
    seen = (scrollY + innerHeight) / Math.max(1, d.scrollHeight);
  }
  phase.scrolled = Math.max(phase.scrolled, Math.min(1, seen));
}

async function tick(): Promise<void> {
  if (location.pathname !== lastPath) {
    lastPath = location.pathname;
    void onPath();
    return;
  }
  if (phase.kind !== "reading") return;
  measure();
  const secs = (Date.now() - phase.opened) / 1000;
  render();
  // A little past the minute, so Sanity's own clock agrees.
  if (secs < MIN_SECONDS + 2 || phase.scrolled < MIN_SCROLL || phase.claiming) return;
  if (phase.tries >= 10) return;
  phase.claiming = true;
  phase.tries++;
  const current = phase;
  const r = await ask<XpClaimResult>({ type: "xpClaim", slug: current.slug });
  if (phase !== current) return;
  current.claiming = false;
  if (!r || r.status === "unavailable" || r.status === "already") {
    phase = { kind: "idle" };
  } else if (r.status === "too_soon") {
    return; // ask again on a later tick
  } else {
    phase = { kind: "done", result: r };
  }
  render();
}

// ---------------------------------------------------------------- the card

const CSS = `
:host { all: initial; }
.card { position: fixed; top: 16px; right: 16px; z-index: 2147483646; width: 340px; box-sizing: border-box; padding: 16px;
  border-radius: 20px; background: #231a15; color: #ffffff; box-shadow: 0 16px 40px rgba(35,26,21,.28);
  font-family: Nunito, ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif; display: flex; flex-direction: column; gap: 12px;
}
.card.enter { animation: rise .25s cubic-bezier(.23,1,.32,1); }
@keyframes rise { from { opacity: 0; transform: translateY(-8px); } }
@media (prefers-reduced-motion: reduce) { .card { animation: none; } }
.head { display: flex; align-items: center; gap: 12px; }
.mark { position: relative; width: 44px; height: 44px; flex: none; }
.mark .shield { position: absolute; left: 11px; top: 11px; }
.tick { position: absolute; right: -4px; bottom: -4px; width: 20px; height: 20px; border-radius: 50%; background: #2e9e4f;
  border: 2px solid #231a15; display: flex; align-items: center; justify-content: center; }
.kicker { font-size: 12px; font-weight: 900; letter-spacing: .1em; color: #f4c430; }
.title { font-size: 17px; font-weight: 900; }
.big { font-size: 30px; font-weight: 900; letter-spacing: -.02em; line-height: 1.1; }
.close { margin-left: auto; width: 32px; height: 32px; border-radius: 10px; border: none; background: #3a2e26; color: #e4d9cf;
  font: inherit; font-size: 18px; font-weight: 900; cursor: pointer; }
.chips { display: flex; gap: 8px; }
.chip { flex: 1; padding: 8px 10px; border-radius: 12px; background: #3a2e26; font-size: 13px; font-weight: 800; color: #e4d9cf; }
.chip b { color: #ffffff; }
.chip.ok b { color: #61d184; }
.text { margin: 0; font-size: 13.5px; font-weight: 700; color: #e4d9cf; line-height: 1.45; }
.text b { color: #ffffff; }
.actions { display: flex; gap: 8px; }
.actions a { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 44px; border-radius: 12px;
  font-size: 14px; font-weight: 900; text-decoration: none; }
.primary { background: #f6c945; color: #231a15; box-shadow: 0 3px 0 #d9a914; }
.secondary { background: #3a2e26; color: #ffffff; }
button:focus-visible, a:focus-visible { outline: 3px solid #f4c430; outline-offset: 2px; }
`;

const SHIELD = `<svg class="shield" width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="16" cy="5.5" rx="9" ry="2.8" fill="none" stroke="#f4c430" stroke-width="2.6"></ellipse><path fill="#ffffff" d="M16 10 6.5 13.5v6c0 5.4 4 9 9.5 10.5 5.5-1.5 9.5-5.1 9.5-10.5v-6z"></path></svg>`;

function ensureRoot(): ShadowRoot {
  if (root) return root;
  host = document.createElement("sanity-shield-xp");
  root = host.attachShadow({ mode: "closed" });
  document.documentElement.appendChild(host);
  return root;
}

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function mmss(s: number): string {
  const v = Math.min(MIN_SECONDS, Math.floor(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
}

function render(): void {
  const slug = phase.kind === "reading" ? phase.slug : slugOf(location.pathname);
  if (phase.kind === "idle" || (slug && hiddenFor === slug)) {
    if (root) root.replaceChildren();
    return;
  }
  const r = ensureRoot();
  // Slide in only when the card first appears, not on every one-second update.
  const entering = !r.querySelector(".card");
  // Keep keyboard focus on the close button across updates.
  const hadFocus = r.activeElement?.classList.contains("close") ?? false;
  const style = el("style");
  style.textContent = CSS;
  const card = el("section", entering ? "card enter" : "card");
  card.setAttribute("role", "status");
  card.setAttribute("aria-label", "Sanity Shield: reading XP");
  const head = el("div", "head");
  const mark = el("div", "mark");
  const close = el("button", "close", "×") as HTMLButtonElement;
  close.type = "button";
  close.setAttribute("aria-label", "Hide reading XP");
  close.addEventListener("click", () => {
    hiddenFor = slug ?? "";
    render();
  });
  const words = el("div");
  words.append(el("div", "kicker", "READING XP"));

  if (phase.kind === "reading") {
    const secs = (Date.now() - phase.opened) / 1000;
    const time = Math.min(1, secs / MIN_SECONDS);
    const read = Math.min(1, phase.scrolled / MIN_SCROLL);
    const progress = Math.min(time, read);
    const C = 2 * Math.PI * 19;
    mark.innerHTML = `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" fill="none" stroke="#3a2e26" stroke-width="4"></circle><circle cx="22" cy="22" r="19" fill="none" stroke="#f6c945" stroke-width="4" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - progress)).toFixed(1)}" transform="rotate(-90 22 22)"></circle></svg>${SHIELD}`;
    words.append(el("div", "title", `This article earns ${phase.xp} XP`));
    head.append(mark, words, close);
    const chips = el("div", "chips");
    const c1 = el("span", time >= 1 ? "chip ok" : "chip", "Time · ");
    c1.append(el("b", undefined, `${mmss(secs)} of 1:00`));
    const c2 = el("span", read >= 1 ? "chip ok" : "chip", "Read · ");
    c2.append(el("b", undefined, `${Math.round(Math.min(phase.scrolled, MIN_SCROLL) * 100)}% of ${Math.round(MIN_SCROLL * 100)}%`));
    chips.append(c1, c2);
    const note = el("p", "text");
    note.append(time >= 1 && read >= 1 ? "Collecting your XP from Sanity…" : "Keep reading: Sanity gives the XP when both are done.");
    if (phase.balance !== null && !(time >= 1 && read >= 1)) note.append(` You have ${phase.balance} XP.`);
    card.append(head, chips, note);
  } else {
    const res = phase.result;
    if (res.status === "daily_cap") {
      mark.innerHTML = SHIELD;
      words.append(el("div", "title", "Today's reading XP is earned"));
      head.append(mark, words, close);
      card.append(head, el("p", "text", "Reading earns up to 100 XP a day. Come back tomorrow for this article's XP."));
    } else {
      mark.innerHTML = `<div style="position:absolute;inset:0;border-radius:50%;background:#3a2e26"></div>${SHIELD}<span class="tick"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"></path></svg></span>`;
      words.append(el("div", "big", `+${res.xp ?? 0} XP`));
      head.append(mark, words, close);
      const p = el("p", "text");
      const balance = res.balance ?? 0;
      const ready = Math.floor(balance / PER_MATCH);
      p.append("You now have ");
      p.append(el("b", undefined, `${balance} XP`));
      p.append(ready > 0 ? `: enough for ${ready} extra ${ready === 1 ? "profile" : "profiles"} in Matches.` : `. ${PER_MATCH} XP opens an extra profile in Matches.`);
      if (res.total) p.append(` ${res.read} of ${res.total} articles read.`);
      const actions = el("div", "actions");
      const matches = el("a", "primary", "Open Matches") as HTMLAnchorElement;
      matches.href = `${SANITY}/matches`;
      actions.append(matches);
      if (res.next) {
        const next = el("a", "secondary", "Next article") as HTMLAnchorElement;
        next.href = `${SANITY}/blog/${res.next.slug}`;
        next.title = res.next.title;
        actions.append(next);
      }
      card.append(head, p, actions);
    }
  }
  r.replaceChildren(style, card);
  if (hadFocus) close.focus();
}

addEventListener("scroll", measure, { passive: true });
setInterval(() => void tick(), 1000);
void tick();
