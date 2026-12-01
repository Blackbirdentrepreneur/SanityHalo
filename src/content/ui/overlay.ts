// In-page UI for content scripts: the Warn dialog, the small badge, and the page bar.
// Rendered in a closed shadow root so page scripts can't read what it shows or restyle it.
// Plain DOM (no React) keeps the content scripts small. Styling follows the sanityquery.com look (src/ui/tokens.ts):
// a white card with chunky yellow buttons (light), or warm dark (dark), following the theme setting.
import { CHIPS_ON_INV, DARK, FONT_STACK, LIGHT, MARK_SVG, MONO_STACK, resolveTheme, type ThemeSetting } from "../../ui/tokens";

const CSS = `
:host { all: initial; }
.root { ${LIGHT} ${CHIPS_ON_INV} font-family: ${FONT_STACK}; color: var(--ink); -webkit-font-smoothing: antialiased; }
.root[data-theme="dark"] { ${DARK} }
.card {
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; width: 384px; max-width: calc(100vw - 40px); box-sizing: border-box;
  background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--float-shadow);
  padding: 16px; animation: rise .22s cubic-bezier(.23,1,.32,1); font-size: 14px; line-height: 1.45; font-weight: 700;
}
@keyframes rise { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: none } }
@media (prefers-reduced-motion: reduce) { .card, .badge, .bar { animation: none } }
.head { display: flex; gap: 10px; align-items: center; margin-bottom: 4px; }
.shield { flex: none; }
.shield .halo { stroke: var(--inv-halo); } .shield .body { fill: var(--inv-shield); }
.card .shield .halo { stroke: var(--yellow-edge); } .card .shield .body { fill: var(--ink); }
h2 { font-family: inherit; font-weight: 900; font-size: 17px; letter-spacing: -0.01em; margin: 0; line-height: 1.25; color: var(--ink); }
p { margin: 6px 0 0; color: var(--muted); font-weight: 700; }
ul { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 6px; max-height: 180px; overflow: auto; }
li { display: flex; justify-content: space-between; gap: 12px; padding: 8px 11px; border-radius: 10px; background: var(--fill); border: 1px solid var(--line-soft); font-size: 13px; }
li .what { font-weight: 800; color: var(--ink); }
li .val { color: var(--muted); font-family: ${MONO_STACK}; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 55%; }
li.low .what::after { content: " · maybe"; font-weight: 700; color: var(--muted); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; justify-content: flex-end; align-items: center; }
button { font: inherit; font-size: 13.5px; font-weight: 900; border-radius: 12px; min-height: 36px; padding: 0 14px; cursor: pointer; border: 0; transition: background-color 150ms, color 150ms; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.primary { background: var(--primary); color: var(--primary-ink); box-shadow: 0 3px 0 var(--primary-edge); }
.primary:hover { filter: brightness(1.04); }
.primary:active { transform: translateY(2px); box-shadow: 0 1px 0 var(--primary-edge); }
.outline { background: var(--bg); color: var(--ink); border: 2px solid var(--line); box-shadow: 0 3px 0 var(--line); }
.outline:hover { background: var(--fill-2); }
.ghost { background: transparent; color: var(--muted); }
.ghost:hover { color: var(--ink); background: var(--fill-2); }
.foot { margin-top: 10px; font-size: 12px; color: var(--muted); }
.badge, .bar { background: var(--inv-bg); color: var(--inv-ink); box-shadow: var(--float-shadow); }
.badge {
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; display: flex; gap: 8px; align-items: center;
  border-radius: 999px; padding: 8px 16px 8px 9px; font-size: 13px; font-weight: 800; animation: rise .2s ease-out; max-width: calc(100vw - 40px);
}
.bar {
  position: fixed; right: 20px; top: 20px; z-index: 2147483647; width: 400px; max-width: calc(100vw - 40px); box-sizing: border-box;
  border-radius: var(--radius); padding: 12px 12px 14px 14px; display: grid; gap: 10px; animation: rise .22s cubic-bezier(.23,1,.32,1); font-size: 14px;
}
.bar .top { display: flex; align-items: center; gap: 10px; }
.bar .title { flex: 1; font-size: 15px; font-weight: 900; }
.bar .details { background: none; color: var(--inv-accent); font-weight: 900; min-height: 30px; padding: 0 6px; font-size: 13.5px; }
.bar .details:hover { text-decoration: underline; text-underline-offset: 3px; }
.bar .close { width: 28px; min-height: 28px; padding: 0; border-radius: 8px; background: var(--inv-fill); display: flex; align-items: center; justify-content: center; }
.bar .close svg { stroke: var(--inv-muted); }
.bar .close:hover svg { stroke: var(--inv-ink); }
.bar .text { color: var(--inv-muted); font-size: 13.5px; line-height: 1.45; margin: 0; font-weight: 700; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { font-size: 12px; font-weight: 800; border-radius: 999px; padding: 3px 10px; border: 1px solid transparent; }
.chip.red { background: var(--chip-red-bg); color: var(--chip-red-ink); border-color: var(--chip-red-line); }
.chip.green { background: var(--chip-green-bg); color: var(--chip-green-ink); border-color: var(--chip-green-line); }
.chip.cream { background: var(--chip-cream-bg); color: var(--chip-cream-ink); border-color: var(--chip-cream-line); }
.chip.grey { background: var(--inv-fill); color: var(--inv-muted); border-color: var(--inv-line); }
.peek {
  position: fixed; right: 20px; top: 20px; z-index: 2147483647; width: 52px; height: 52px; box-sizing: border-box;
  border-radius: 999px; background: var(--inv-bg); box-shadow: var(--float-shadow); display: flex; align-items: center; justify-content: center;
  cursor: pointer; animation: pop .28s cubic-bezier(.23,1,.32,1); border: 0; padding: 0;
}
@keyframes pop { from { opacity: 0; transform: translateY(-6px) scale(.85) } to { opacity: 1; transform: none } }
.mark { position: relative; display: inline-flex; flex: none; }
.status { position: absolute; right: -5px; bottom: -4px; height: 16px; min-width: 16px; box-sizing: border-box; border-radius: 999px;
  display: flex; align-items: center; justify-content: center; gap: 2px; padding: 0 3px; border: 2px solid var(--inv-bg); }
.status.loading { background: var(--yellow); padding: 0 4px; }
.status.loading i { width: 3px; height: 3px; border-radius: 50%; background: #231a15; display: block; animation: hop 1s infinite ease-in-out; }
.status.loading i:nth-child(2) { animation-delay: .15s } .status.loading i:nth-child(3) { animation-delay: .3s }
@keyframes hop { 0%, 60%, 100% { transform: translateY(0); opacity: .55 } 30% { transform: translateY(-3px); opacity: 1 } }
.status.green { background: #2e9e4f; } .status.red { background: #e5484d; } .status.grey { background: #8a7f77; }
.status svg { stroke: #ffffff; }
.status.done { animation: pop .25s cubic-bezier(.23,1,.32,1); }
.bar.grow { animation: grow .42s cubic-bezier(.23,1,.32,1); }
@keyframes grow { from { clip-path: inset(0 0 calc(100% - 52px) calc(100% - 52px) round 26px); } to { clip-path: inset(0 round 14px); } }
@media (prefers-reduced-motion: reduce) { .peek, .bar.grow, .status.done { animation: none } .status.loading i { animation: none; opacity: 1 } }
.mute { justify-self: start; background: none; color: var(--inv-muted); font-size: 12px; min-height: 22px; padding: 0; }
.mute:hover { color: var(--inv-ink); text-decoration: underline; }
`;

const CHECK_SVG = `<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>`;
const CROSS_SVG = `<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke-width="4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"></path></svg>`;
const QUESTION = `<svg width="8" height="9" viewBox="0 0 24 24" fill="none" stroke-width="4" stroke-linecap="round" aria-hidden="true"><path d="M8.5 8.5a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3v.5M12 19.5v.01"></path></svg>`;

export type PeekTone = "green" | "red" | "grey";

/** The swan with a small status badge at its bottom-right: jumping dots while reading, then a check, cross or "?". */
function markWithStatus(size: number, status: "loading" | PeekTone): HTMLElement {
  const m = el("span", "mark");
  m.innerHTML = MARK_SVG(size);
  const s = el("span", `status ${status}`);
  if (status === "loading") s.append(el("i"), el("i"), el("i"));
  else {
    s.classList.add("done");
    s.innerHTML = status === "green" ? CHECK_SVG : status === "red" ? CROSS_SVG : QUESTION;
  }
  m.append(s);
  return m;
}

const CLOSE_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"></path></svg>`;

let host: HTMLElement | null = null;
let shadow: ShadowRoot | null = null;
let themeSetting: ThemeSetting = "auto";

/** Content scripts call this with the user's theme setting. */
export function setTheme(t: ThemeSetting | undefined): void {
  themeSetting = t ?? "auto";
  const c = shadow?.querySelector(".root") as HTMLElement | null;
  if (c) c.dataset.theme = resolveTheme(themeSetting);
}

function root(): ShadowRoot {
  if (shadow && host?.isConnected) return shadow;
  host = document.createElement("sanity-shield-ui");
  shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = CSS;
  const wrap = document.createElement("div");
  wrap.className = "root";
  wrap.dataset.theme = resolveTheme(themeSetting);
  shadow.append(style, wrap);
  (document.body ?? document.documentElement).appendChild(host);
  return shadow;
}

function container(): HTMLElement {
  const c = root().querySelector(".root") as HTMLElement;
  c.dataset.theme = resolveTheme(themeSetting);
  return c;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export interface DialogItem {
  what: string;
  value: string;
  low?: boolean;
}

export interface DialogAction<T extends string> {
  id: T;
  label: string;
  style: "primary" | "outline" | "ghost";
}

let closeCurrent: (() => void) | null = null;

/** Show the Warn dialog and resolve with the chosen action id (Escape = the cancel id). */
export function showDialog<T extends string>(opts: {
  title: string;
  body: string;
  items: DialogItem[];
  actions: DialogAction<T>[];
  cancelId: T;
  focusId?: T;
  foot?: string;
}): Promise<T> {
  closeCurrent?.();
  return new Promise((resolve) => {
    const card = el("div", "card");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-modal", "false");
    card.setAttribute("aria-label", opts.title);
    const head = el("div", "head");
    head.innerHTML = MARK_SVG(26);
    head.append(el("h2", undefined, opts.title));
    card.append(head, el("p", undefined, opts.body));
    if (opts.items.length) {
      const ul = el("ul");
      for (const it of opts.items.slice(0, 20)) {
        const li = el("li", it.low ? "low" : undefined);
        li.append(el("span", "what", it.what), el("span", "val", it.value));
        ul.append(li);
      }
      if (opts.items.length > 20) ul.append(el("li", undefined, `…and ${opts.items.length - 20} more`));
      card.append(ul);
    }
    const actions = el("div", "actions");
    let focusBtn: HTMLButtonElement | null = null;
    const finish = (id: T) => {
      document.removeEventListener("keydown", onKey, true);
      card.remove();
      closeCurrent = null;
      resolve(id);
    };
    for (const a of opts.actions) {
      const b = el("button", a.style, a.label);
      b.type = "button";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        finish(a.id);
      });
      if (a.id === (opts.focusId ?? opts.cancelId)) focusBtn = b;
      actions.append(b);
    }
    card.append(actions);
    if (opts.foot) card.append(el("div", "foot", opts.foot));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(opts.cancelId);
      }
    };
    document.addEventListener("keydown", onKey, true);
    closeCurrent = () => finish(opts.cancelId);
    container().append(card);
    setTimeout(() => (focusBtn as HTMLButtonElement | null)?.focus(), 0);
  });
}

let badgeTimer: ReturnType<typeof setTimeout> | undefined;

/** Small pill that explains what Shield just did, then fades. */
export function showBadge(text: string, ms = 4500): void {
  const c = container();
  c.querySelector(".badge")?.remove();
  const b = el("div", "badge");
  b.setAttribute("role", "status");
  b.innerHTML = MARK_SVG(18);
  b.append(el("span", undefined, text));
  c.append(b);
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(() => b.remove(), ms);
}

export interface BarChip {
  label: string;
  tone: "red" | "green" | "cream" | "grey";
}

/** The page bar: slides in at the top right after a policy check. */
export function showBar(opts: { title: string; chips?: BarChip[]; text?: string; onDetails?: () => void; onMute?: () => void; muteLabel?: string; ms?: number; tone?: PeekTone; grow?: boolean }): void {
  const c = container();
  c.querySelector(".bar")?.remove();
  c.querySelector(".peek")?.remove();
  const bar = el("div", opts.grow ? "bar grow" : "bar");
  bar.setAttribute("role", "status");
  const top = el("div", "top");
  if (opts.tone) top.append(markWithStatus(22, opts.tone));
  else top.innerHTML = MARK_SVG(22);
  top.append(el("span", "title", opts.title));
  if (opts.onDetails) {
    const d = el("button", "details", "Details");
    d.type = "button";
    d.addEventListener("click", () => {
      bar.remove();
      opts.onDetails!();
    });
    top.append(d);
  }
  const close = el("button", "close");
  close.type = "button";
  close.setAttribute("aria-label", "Dismiss");
  close.innerHTML = CLOSE_SVG;
  close.addEventListener("click", () => bar.remove());
  top.append(close);
  bar.append(top);
  if (opts.text) bar.append(el("p", "text", opts.text));
  if (opts.chips?.length) {
    const row = el("div", "chips");
    for (const ch of opts.chips) row.append(el("span", `chip ${ch.tone}`, ch.label));
    bar.append(row);
  }
  if (opts.onMute) {
    const m = el("button", "mute", opts.muteLabel ?? "Don't show this for this site");
    m.type = "button";
    m.addEventListener("click", () => {
      bar.remove();
      opts.onMute!();
    });
    bar.append(m);
  }
  c.append(bar);
  setTimeout(() => bar.remove(), opts.ms ?? 15000);
}

// ------------------------------------------------------------ the peek: a small swan while the policy is read

let peekStarted = 0;
let peekTimer: ReturnType<typeof setTimeout> | undefined;

/** The small swan at the top right with jumping dots while Shield reads the site's policy. */
export function showPeekLoading(onClick: () => void): void {
  const c = container();
  if (c.querySelector(".bar")) return;
  c.querySelector(".peek")?.remove();
  const p = el("button", "peek");
  p.type = "button";
  p.setAttribute("aria-label", "Shield is reading this site's policy");
  p.append(markWithStatus(30, "loading"));
  p.addEventListener("click", onClick);
  c.append(p);
  peekStarted = Date.now();
  clearTimeout(peekTimer);
  // Never leave the dots spinning if no answer comes.
  peekTimer = setTimeout(() => p.remove(), 45000);
}

/**
 * The answer: the dots turn into a green check, a red cross or a grey "?", then the swan opens into the
 * compact bar. Dots show for at least a moment so the change reads as an answer.
 */
export function showPeekResult(tone: PeekTone, bar: Parameters<typeof showBar>[0]): void {
  const c = container();
  clearTimeout(peekTimer);
  const wait = Math.max(0, 700 - (Date.now() - peekStarted));
  peekTimer = setTimeout(() => {
    let p = c.querySelector(".peek") as HTMLElement | null;
    if (!p) {
      p = el("button", "peek");
      (p as HTMLButtonElement).type = "button";
      c.append(p);
    }
    p.setAttribute("aria-label", bar.title);
    p.replaceChildren(markWithStatus(30, tone));
    peekTimer = setTimeout(() => showBar({ ...bar, tone, grow: true }), 1100);
  }, wait);
}

/** What the in-page UI is showing, for tests and the diagnostic report. Never sent to the page. */
export function uiState(): string {
  const c = shadow?.querySelector(".root");
  if (!c) return "";
  const parts: string[] = [];
  const peek = c.querySelector(".peek .status");
  if (peek) parts.push("peek:" + [...peek.classList].filter((x) => x !== "status" && x !== "done").join(""));
  const bar = c.querySelector(".bar");
  if (bar) parts.push("bar:" + (bar.querySelector(".title")?.textContent ?? ""));
  if (c.querySelector(".badge")) parts.push("badge");
  if (c.querySelector(".card")) parts.push("dialog");
  return parts.join("|");
}
