// Human check: with "Ask for Touch ID" on, the actions that weaken Shield need a person at the Mac.
// An AI agent driving the browser can click any button, but it can't put a finger on the sensor.
//
// Chrome: a passkey created by Shield's own settings page (WebAuthn on the extension's origin, kept by
// Chrome or iCloud Keychain behind Touch ID). Each check signs a fresh challenge, and the background worker
// verifies the signature with the public key saved when the passkey was made, so a forged "yes" can't pass.
// Safari: the Shield Mac app asks macOS (LocalAuthentication) through native messaging.
import type { Mode, Settings } from "./types";

export type HumanReason = "send" | "paste" | "upload" | "settings" | "words" | "manuscript";

export const REASON_TEXT: Record<HumanReason, string> = {
  send: "send a message with private information",
  paste: "paste private information",
  upload: "upload a file with private information",
  settings: "lower Shield's protection",
  words: "show your private words",
  manuscript: "stop protecting a manuscript",
};

/** Saved when the passkey is made. */
export interface HumanKey {
  credentialId: string; // base64url
  publicKey: string; // base64 SPKI
  alg: number; // COSE: -7 ES256, -257 RS256
}

const RANK: Record<Mode, number> = { warn: 1, redact: 2, block: 3 };

/**
 * Whether applying `patch` would lower protection, and so needs a human check.
 * Returns a short description of what's being lowered, or null.
 */
export function weakens(old: Settings, patch: Partial<Settings>): string | null {
  const next = { ...old, ...patch };
  if (old.humanCheck && !next.humanCheck) return "turn off the Touch ID check";

  const modeOf = (s: Settings, site: string) => s.siteModes[site] ?? s.mode;
  if (RANK[next.mode] < RANK[old.mode]) return "use a less strict mode";
  for (const site of new Set([...Object.keys(old.siteModes), ...Object.keys(next.siteModes)])) {
    if (RANK[modeOf(next, site)] < RANK[modeOf(old, site)]) return `use a less strict mode on ${site}`;
  }

  for (const [site, rule] of Object.entries(next.siteRules)) {
    const was = old.siteRules[site] ?? {};
    if (rule.off && !was.off) return `turn checks off on ${site}`;
    const before = new Set(was.skipGroups ?? []);
    if ((rule.skipGroups ?? []).some((g) => !before.has(g))) return `skip a check on ${site}`;
  }

  for (const g of Object.keys(old.groups) as (keyof Settings["groups"])[]) {
    if (old.groups[g] && !next.groups[g]) return "turn off a kind of check";
  }
  if (old.checkUploads && !next.checkUploads) return "stop checking uploads";
  if (old.entropyCheck && !next.entropyCheck) return "stop flagging possible secrets";
  if (old.scriptBlocking && !next.scriptBlocking) return "stop blocking hidden AI scripts";

  const words = new Set(next.customWords.map((w) => w.toLowerCase()));
  if (old.customWords.some((w) => !words.has(w.toLowerCase()))) return "remove a private word";
  const sites = new Set(next.extraAiSites);
  if (old.extraAiSites.some((s) => !sites.has(s))) return "stop protecting an AI site";

  for (const [site, ids] of Object.entries(next.allowedServices)) {
    const was = new Set(old.allowedServices[site] ?? []);
    if (ids.some((id) => !was.has(id))) return `allow a hidden AI script on ${site}`;
  }
  return null;
}

// ---------------------------------------------------------------- encoding

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

// ---------------------------------------------------------------- verification

/** What the confirm page sends back: the WebAuthn assertion, base64url-encoded. */
export interface Assertion {
  credentialId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

/** WebAuthn ES256 signatures are DER; WebCrypto wants r||s (64 bytes). */
function derToRaw(der: Uint8Array): Uint8Array {
  let i = 2;
  if (der[1] & 0x80) i += der[1] & 0x7f;
  const part = (): Uint8Array => {
    if (der[i] !== 0x02) throw new Error("bad signature");
    const len = der[i + 1];
    let v = der.slice(i + 2, i + 2 + len);
    i += 2 + len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = part();
  const s = part();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

/**
 * Check an assertion: the right passkey, the right challenge and origin, a person verified on the device
 * (UV flag), and a valid signature from the saved public key.
 */
export async function verifyAssertion(key: HumanKey, a: Assertion, challenge: string, origin: string): Promise<boolean> {
  try {
    if (a.credentialId !== key.credentialId) return false;
    const clientBytes = fromB64url(a.clientDataJSON);
    const client = JSON.parse(new TextDecoder().decode(clientBytes)) as { type: string; challenge: string; origin: string };
    if (client.type !== "webauthn.get" || client.challenge !== challenge || client.origin !== origin) return false;
    const auth = fromB64url(a.authenticatorData);
    const flags = auth[32];
    if (!(flags & 0x01) || !(flags & 0x04)) return false; // user present and user verified
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", clientBytes));
    const signed = new Uint8Array(auth.length + hash.length);
    signed.set(auth, 0);
    signed.set(hash, auth.length);
    const spki = Uint8Array.from(atob(key.publicKey), (c) => c.charCodeAt(0));
    const sig = fromB64url(a.signature);
    if (key.alg === -7) {
      const k = await crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, derToRaw(sig), signed);
    }
    if (key.alg === -257) {
      const k = await crypto.subtle.importKey("spki", spki, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
      return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", k, sig, signed);
    }
    return false;
  } catch {
    return false;
  }
}
