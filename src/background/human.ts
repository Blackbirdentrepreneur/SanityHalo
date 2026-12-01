// The background side of the human check (see shared/human.ts). One check at a time: a second request
// while a confirm window is open waits for the same answer.
import { REASON_TEXT, b64url, verifyAssertion, type Assertion, type HumanKey, type HumanReason } from "../shared/human";
import { KEYS, get, getSettings } from "../shared/storage";

interface Pending {
  reason: HumanReason;
  what?: string;
  challenge: string;
  windowId?: number;
  done: (ok: boolean) => void;
}

const pending = new Map<string, Pending>();
let current: Promise<boolean> | null = null;

const TIMEOUT_MS = 2 * 60 * 1000;

/**
 * Ask a person to confirm with Touch ID (or the Mac password). True at once when the check is off.
 * `what` adds detail for settings changes, e.g. "turn checks off on example.com".
 */
export async function humanCheck(reason: HumanReason, what?: string, force = false): Promise<boolean> {
  if (!force && !(await getSettings()).humanCheck) return true;
  if (current) return current;
  current = (process.env.BROWSER === "safari" ? nativeCheck(reason, what) : passkeyCheck(reason, what)).finally(() => (current = null));
  return current;
}

// ---------------------------------------------------------------- Safari: the Mac app asks macOS

async function nativeCheck(reason: HumanReason, what?: string): Promise<boolean> {
  try {
    const r = (await chrome.runtime.sendNativeMessage("com.sanityquery.shield", {
      type: "humanCheck",
      reason: `Shield: ${what ?? REASON_TEXT[reason]}`,
    })) as { ok?: boolean } | undefined;
    return r?.ok === true;
  } catch (e) {
    console.warn("[Sanity Shield] Touch ID check failed", e);
    return false;
  }
}

// ---------------------------------------------------------------- Chrome: the passkey, in a small window

async function passkeyCheck(reason: HumanReason, what?: string): Promise<boolean> {
  const key = await get<HumanKey>(KEYS.humanKey);
  // Without a passkey there is nothing to check against. Settings only turns the check on after making one,
  // so this means the passkey was lost: let the action through rather than lock the person out.
  if (!key) return true;
  const id = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64url(crypto.getRandomValues(new Uint8Array(32)));
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.windows.onRemoved.removeListener(onClosed);
      const p = pending.get(id);
      pending.delete(id);
      if (p?.windowId !== undefined) void chrome.windows.remove(p.windowId).catch(() => {});
      resolve(ok);
    };
    const onClosed = (windowId: number) => {
      if (pending.get(id)?.windowId === windowId) finish(false);
    };
    const timer = setTimeout(() => finish(false), TIMEOUT_MS);
    pending.set(id, { reason, what, challenge, done: finish });
    chrome.windows.onRemoved.addListener(onClosed);
    void chrome.windows
      .create({ url: chrome.runtime.getURL(`confirm.html?id=${id}`), type: "popup", width: 420, height: 380, focused: true })
      .then((w) => {
        const p = pending.get(id);
        if (p) p.windowId = w?.id;
      })
      .catch(() => finish(false));
  });
}

/** The confirm window asks what to sign. */
export async function challengeFor(id: string): Promise<{ challenge: string; credentialId: string; reason: HumanReason; what: string } | undefined> {
  const p = pending.get(id);
  const key = await get<HumanKey>(KEYS.humanKey);
  if (!p || !key) return undefined;
  return { challenge: p.challenge, credentialId: key.credentialId, reason: p.reason, what: p.what ?? REASON_TEXT[p.reason] };
}

/** The confirm window sends the signed challenge; only a valid signature from the saved passkey counts. */
export async function answer(id: string, assertion: Assertion): Promise<boolean> {
  const p = pending.get(id);
  const key = await get<HumanKey>(KEYS.humanKey);
  if (!p || !key) return false;
  const ok = await verifyAssertion(key, assertion, p.challenge, chrome.runtime.getURL("").replace(/\/$/, ""));
  if (ok) p.done(true);
  return ok;
}

export function cancel(id: string): void {
  pending.get(id)?.done(false);
}
