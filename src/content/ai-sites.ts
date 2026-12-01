// Launch AI chat sites (layer 1). Selectors break when sites redesign, so each site lists
// a few candidates and the guard always falls back to generic rules (focused editor,
// buttons labelled send/submit). Fixing a site means editing only its entry here.

export interface AiSite {
  id: string;
  name: string;
  /** Hostnames without www. */
  hosts: string[];
  /** Only guard pages under this path (x.com hosts much more than Grok). */
  pathPrefix?: string;
  composer: string[];
  send: string[];
}

export const AI_SITES: AiSite[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    hosts: ["chatgpt.com", "chat.openai.com"],
    composer: ["#prompt-textarea", "div.ProseMirror[contenteditable='true']", "textarea[data-id='root']"],
    send: ["button[data-testid='send-button']", "#composer-submit-button", "button[aria-label='Send prompt']"],
  },
  {
    id: "gemini",
    name: "Gemini",
    hosts: ["gemini.google.com"],
    composer: ["rich-textarea .ql-editor[contenteditable='true']", "div.ql-editor[contenteditable='true']"],
    send: ["button.send-button", "button[aria-label='Send message']", "button[aria-label*='Send' i]"],
  },
  {
    id: "claude",
    name: "Claude",
    hosts: ["claude.ai"],
    composer: ["div.ProseMirror[contenteditable='true']", "div[contenteditable='true'][aria-label*='prompt' i]"],
    send: ["button[aria-label='Send message']", "button[aria-label='Send Message']", "button[aria-label*='Send' i]"],
  },
  {
    id: "copilot",
    name: "Copilot",
    hosts: ["copilot.microsoft.com"],
    composer: ["textarea#userInput", "textarea[data-testid='composer-input']", "textarea"],
    send: ["button[data-testid='submit-button']", "button[title='Submit message']", "button[aria-label*='Submit' i]"],
  },
  {
    id: "perplexity",
    name: "Perplexity",
    hosts: ["perplexity.ai"],
    composer: ["#ask-input", "div[contenteditable='true'][role='textbox']", "textarea"],
    send: ["button[data-testid='submit-button']", "button[aria-label='Submit']", "button[aria-label*='Submit' i]"],
  },
  {
    id: "meta",
    name: "Meta AI",
    hosts: ["meta.ai"],
    composer: ["div[contenteditable='true'][role='textbox']", "textarea"],
    send: ["div[aria-label='Send message'][role='button']", "[aria-label='Send message']", "[aria-label='Send']"],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    hosts: ["chat.deepseek.com"],
    composer: ["textarea#chat-input", "textarea"],
    send: ["div[role='button'][aria-disabled='false']:has(svg)", "button[type='submit']"],
  },
  {
    id: "grok",
    name: "Grok",
    hosts: ["grok.com", "x.com"],
    composer: ["textarea[aria-label*='Grok' i]", "div[contenteditable='true']", "textarea"],
    send: ["button[type='submit']", "button[aria-label='Submit']", "button[aria-label*='Grok something' i]"],
  },
];

/** x.com only counts on the Grok pages. */
export const PATH_PREFIX: Record<string, string> = { "x.com": "/i/grok" };

export const GENERIC_SEND = [
  "button[type='submit']",
  "button[aria-label*='send' i]",
  "button[aria-label*='submit' i]",
  "[role='button'][aria-label*='send' i]",
  "[data-testid*='send' i]",
  "[data-testid*='submit' i]",
];

// Chat composers are textareas or rich editors. Single-line inputs (search, login) are left alone.
export const EDITABLE = "textarea, [contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']";

export function siteForHost(host: string, path: string): AiSite | undefined {
  const h = host.replace(/^www\./, "");
  return AI_SITES.find((s) => s.hosts.includes(h) && (!PATH_PREFIX[h] || path.startsWith(PATH_PREFIX[h])));
}

/** Match patterns for the manifest's ai-guard content script. */
export function aiMatchPatterns(): string[] {
  const out: string[] = [];
  for (const s of AI_SITES) for (const h of s.hosts) out.push(`https://${h}/*`, `https://*.${h}/*`);
  return [...new Set(out)];
}
