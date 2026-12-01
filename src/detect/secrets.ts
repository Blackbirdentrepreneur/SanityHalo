import type { Finding } from "../shared/types";

/** Known key formats. Each has a fixed prefix or structure, so these are high-confidence. */
const KEY_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "Anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: "OpenAI key", re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { name: "AWS access key", re: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g },
  { name: "AWS secret key", re: /(?<=aws.{0,30}(?:secret|key).{0,10}[:=]\s*["']?)[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/gi },
  { name: "GitHub token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,255}\b/g },
  { name: "GitHub token", re: /\bgithub_pat_[A-Za-z0-9_]{60,255}\b/g },
  { name: "Stripe secret key", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: "Slack token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: "Hugging Face token", re: /\bhf_[A-Za-z0-9]{30,}\b/g },
  { name: "npm token", re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: "SendGrid key", re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g },
  { name: "Twilio key", re: /\bSK[0-9a-f]{32}\b/g },
  { name: "Mailgun key", re: /\bkey-[0-9a-z]{32}\b/g },
  { name: "Private key", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g },
  { name: "Access token (JWT)", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: "Connection string with password", re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:@/]+:[^\s@/]+@[^\s]+/g },
];

// "password: hunter2", "pwd = ...", "passcode is 1234" -> the value after the label.
const PASSWORD_RE = /\b(?:password|passwd|pwd|passcode|passphrase|contraseña|pin)\b\s*(?:is|:|=|-)\s*["']?([^\s"'\n]{4,64})/gi;

export function findKeys(text: string): Finding[] {
  const out: Finding[] = [];
  for (const { name, re } of KEY_PATTERNS) {
    for (const m of text.matchAll(re)) {
      out.push({ type: "api_key", start: m.index!, end: m.index! + m[0].length, value: m[0], confidence: "high", detail: name });
    }
  }
  return out;
}

export function findPasswords(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(PASSWORD_RE)) {
    const value = m[1];
    // Skip prose like "password is required" / "password: (hidden)".
    if (/^(required|optional|incorrect|wrong|invalid|forgotten|reset|hidden|none|null|empty|\*+|•+)$/i.test(value)) continue;
    if (/^[a-z]+$/.test(value) && value.length < 6) continue;
    const start = m.index! + m[0].lastIndexOf(value);
    out.push({ type: "password", start, end: start + value.length, value, confidence: "high", detail: "Password" });
  }
  return out;
}

export function shannonEntropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const URL_RE = /\bhttps?:\/\/\S+/g;
const TOKEN_RE = /[A-Za-z0-9+/_=.-]{24,}/g;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Random-looking strings that may be secrets with no known prefix.
 * Lower confidence. Skips URLs, UUIDs, plain hex up to 64 chars (commit and file hashes),
 * file paths, and anything without a mix of letters and digits.
 */
export function findHighEntropy(text: string): Finding[] {
  const masked = text.replace(URL_RE, (u) => " ".repeat(u.length));
  const out: Finding[] = [];
  for (const m of masked.matchAll(TOKEN_RE)) {
    const tok = m[0].replace(/^[._-]+|[._=-]+$/g, (x) => (x.includes("=") ? x : ""));
    if (tok.length < 24 || tok.length > 512) continue;
    if (UUID_RE.test(tok)) continue;
    if (/^[0-9a-f]+$/i.test(tok) && tok.length <= 64) continue;
    if (/^[A-Za-z]+$/.test(tok) || /^\d+$/.test(tok)) continue;
    if (tok.includes("/") && /^[\w./-]+$/.test(tok) && /[a-z]{3,}\/[a-z]{3,}/i.test(tok)) continue; // a path
    if (/^[\w-]+(\.[\w-]+){2,}$/.test(tok) && !/\d{3}/.test(tok)) continue; // dotted names like a.b.c
    const classes = [/[a-z]/, /[A-Z]/, /\d/].filter((r) => r.test(tok)).length;
    if (classes < 3) continue;
    if (shannonEntropy(tok) < 4.0) continue;
    const start = m.index! + m[0].indexOf(tok);
    out.push({ type: "secret", start, end: start + tok.length, value: tok, confidence: "low", detail: "Random-looking string (possible secret)" });
  }
  return out;
}
