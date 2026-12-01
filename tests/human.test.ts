import { describe, expect, test } from "bun:test";
import { b64url, verifyAssertion, weakens, type HumanKey } from "../src/shared/human";
import { DEFAULT_SETTINGS } from "../src/shared/settings";
import type { Settings } from "../src/shared/types";

const base: Settings = { ...DEFAULT_SETTINGS, mode: "redact", customWords: ["Project Falcon"], extraAiSites: ["chat.example"], humanCheck: true };

describe("weakens", () => {
  test("stronger or neutral changes pass", () => {
    expect(weakens(base, { mode: "block" })).toBeNull();
    expect(weakens(base, { customWords: ["Project Falcon", "Acme"] })).toBeNull();
    expect(weakens(base, { pagePeek: "never" })).toBeNull();
    expect(weakens({ ...base, humanCheck: false }, { humanCheck: true })).toBeNull();
    expect(weakens(base, { siteModes: { "x.com": "block" } })).toBeNull();
  });
  test("lowering protection is caught", () => {
    expect(weakens(base, { mode: "warn" })).not.toBeNull();
    expect(weakens(base, { siteModes: { "x.com": "warn" } })).not.toBeNull();
    expect(weakens({ ...base, siteModes: { "x.com": "block" } }, { siteModes: {} })).not.toBeNull();
    expect(weakens(base, { siteRules: { "x.com": { off: true } } })).not.toBeNull();
    expect(weakens(base, { siteRules: { "x.com": { skipGroups: ["financial"] } } })).not.toBeNull();
    expect(weakens(base, { groups: { ...base.groups, financial: false } })).not.toBeNull();
    expect(weakens(base, { checkUploads: false })).not.toBeNull();
    expect(weakens(base, { scriptBlocking: false })).not.toBeNull();
    expect(weakens(base, { customWords: [] })).not.toBeNull();
    expect(weakens(base, { extraAiSites: [] })).not.toBeNull();
    expect(weakens(base, { allowedServices: { "shop.test": ["intercom"] } })).not.toBeNull();
    expect(weakens(base, { humanCheck: false })).not.toBeNull();
  });
});

// A software stand-in for the Touch ID passkey: same formats a real authenticator produces.
async function fakePasskey() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const key: HumanKey = { credentialId: "cred1", publicKey: btoa(String.fromCharCode(...spki)), alg: -7 };
  const rawToDer = (raw: Uint8Array) => {
    const int = (b: Uint8Array) => {
      let v = b;
      while (v.length > 1 && v[0] === 0) v = v.slice(1);
      if (v[0] & 0x80) v = Uint8Array.from([0, ...v]);
      return [0x02, v.length, ...v];
    };
    const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
    return Uint8Array.from([0x30, body.length, ...body]);
  };
  const sign = async (challenge: string, origin: string, flags = 0x05) => {
    const client = new TextEncoder().encode(JSON.stringify({ type: "webauthn.get", challenge, origin }));
    const auth = new Uint8Array(37);
    auth[32] = flags;
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", client));
    const signed = new Uint8Array([...auth, ...hash]);
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, signed));
    return { credentialId: "cred1", clientDataJSON: b64url(client), authenticatorData: b64url(auth), signature: b64url(rawToDer(raw)) };
  };
  return { key, sign };
}

describe("verifyAssertion", () => {
  const origin = "chrome-extension://abc";
  test("a real signature on the right challenge passes", async () => {
    const { key, sign } = await fakePasskey();
    expect(await verifyAssertion(key, await sign("ch1", origin), "ch1", origin)).toBe(true);
  });
  test("wrong challenge, origin, missing Touch ID or another key fail", async () => {
    const { key, sign } = await fakePasskey();
    const other = await fakePasskey();
    expect(await verifyAssertion(key, await sign("old", origin), "ch1", origin)).toBe(false);
    expect(await verifyAssertion(key, await sign("ch1", "https://evil.test"), "ch1", origin)).toBe(false);
    expect(await verifyAssertion(key, await sign("ch1", origin, 0x01), "ch1", origin)).toBe(false); // present, not verified
    expect(await verifyAssertion(key, await other.sign("ch1", origin), "ch1", origin)).toBe(false);
  });
});
