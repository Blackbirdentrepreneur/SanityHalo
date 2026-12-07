// Sanity Pro. Everything that runs on the device is free for everyone. A writer on Sanity's Pro plan
// (sanityquery.com) also gets the human-reviewed policy list and policy change alerts in Halo.
//
// The writer signs in to their Sanity account in Settings → Sanity account. Only this background worker talks to
// Sanity's server (Supabase): it signs in, keeps the session fresh, and asks for the account's plan and XP.
// Those requests carry the account's session and nothing else: never anything typed, never a site visited.
// The server address and its public (publishable) key come from .env at build time; see .env.example.
import { KEYS, get, getSettings, set, updateSettings } from "../shared/storage";

const URL_BASE = (process.env.SANITY_SUPABASE_URL ?? "").replace(/\/$/, "");
const ANON_KEY = process.env.SANITY_SUPABASE_KEY ?? "";

export const accountConfigured = () => Boolean(URL_BASE && ANON_KEY);

export interface Membership {
  active: boolean;
  /** Kept for the list download's signature; Sanity Pro doesn't send a token to the list server. */
  token?: string;
}

export async function membership(): Promise<Membership> {
  return { active: (await getSettings()).member };
}

/** What's kept on the device for a signed-in account. */
interface Session {
  email: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms
}

/** What Settings shows. */
export interface AccountStatus {
  configured: boolean;
  email?: string;
  plan?: "pro" | "free";
  xp?: number | null;
  checkedAt?: number;
  problem?: string;
}

const headers = (token?: string): Record<string, string> => ({
  apikey: ANON_KEY,
  "content-type": "application/json",
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

async function authRequest(grant: "password" | "refresh_token", body: Record<string, string>): Promise<Session> {
  const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: headers(), body: JSON.stringify(body), credentials: "omit" });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; user?: { email?: string }; error_description?: string; msg?: string };
  if (!r.ok || !j.access_token || !j.refresh_token) {
    throw new Error(r.status === 400 || r.status === 401 ? "That email and password don't match a Sanity account." : (j.error_description ?? j.msg ?? `Sanity's server answered ${r.status}.`));
  }
  return { email: j.user?.email ?? "", accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 };
}

/** A session that is good for at least another minute, refreshed if needed. */
export async function freshSession(): Promise<Session | undefined> {
  const s = await get<Session>(KEYS.sanitySession);
  if (!s) return undefined;
  if (s.expiresAt - Date.now() > 60_000) return s;
  try {
    const next = await authRequest("refresh_token", { refresh_token: s.refreshToken });
    const merged = { ...next, email: next.email || s.email };
    await set(KEYS.sanitySession, merged);
    return merged;
  } catch {
    return undefined;
  }
}

export async function rpc<T>(fn: string, token: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(`${URL_BASE}/rest/v1/rpc/${fn}`, { method: "POST", headers: headers(token), body: JSON.stringify(args), credentials: "omit" });
  if (!r.ok) throw new Error(`${fn}: ${r.status}`);
  return (await r.json()) as T;
}

/** A read from Sanity's REST API as the signed-in writer (row-level security applies). */
export async function select<T>(path: string, token: string): Promise<T> {
  const r = await fetch(`${URL_BASE}/rest/v1/${path}`, { headers: headers(token), credentials: "omit" });
  if (!r.ok) throw new Error(`${path.split("?")[0]}: ${r.status}`);
  return (await r.json()) as T;
}

/** Ask Sanity for the account's plan (and XP), and switch the Pro features on or off to match. */
export async function checkAccount(): Promise<AccountStatus> {
  if (!accountConfigured()) return { configured: false };
  const session = await freshSession();
  if (!session) {
    if (await get<Session>(KEYS.sanitySession)) {
      // The session couldn't be renewed (password changed, signed out elsewhere): sign out here too.
      await signOut();
      return { configured: true, problem: "You were signed out of Sanity. Sign in again to keep earning reading XP." };
    }
    if ((await getSettings()).member) await updateSettings({ member: false });
    return { configured: true };
  }
  try {
    const tier = await rpc<string>("get_effective_tier", session.accessToken);
    const xp = await rpc<number>("get_xp_balance", session.accessToken).catch(() => null);
    const plan = tier === "pro" ? "pro" : "free";
    const status: AccountStatus = { configured: true, email: session.email, plan, xp, checkedAt: Date.now() };
    await set(KEYS.sanityStatus, status);
    if ((await getSettings()).member !== (plan === "pro")) await updateSettings({ member: plan === "pro" });
    return status;
  } catch {
    // Offline or the server is down: keep what was known, and say so.
    const last = await get<AccountStatus>(KEYS.sanityStatus);
    return { ...(last ?? { configured: true }), configured: true, email: session.email, problem: "Couldn't reach Sanity just now. Showing the last check." };
  }
}

export async function signIn(email: string, password: string): Promise<AccountStatus> {
  if (!accountConfigured()) return { configured: false };
  try {
    const s = await authRequest("password", { email: email.trim(), password });
    await set(KEYS.sanitySession, { ...s, email: s.email || email.trim() });
  } catch (e) {
    return { configured: true, problem: (e as Error).message };
  }
  return checkAccount();
}

export async function signOut(): Promise<void> {
  const s = await get<Session>(KEYS.sanitySession);
  if (s && accountConfigured()) {
    await fetch(`${URL_BASE}/auth/v1/logout`, { method: "POST", headers: headers(s.accessToken), credentials: "omit" }).catch(() => {});
  }
  await chrome.storage.local.remove([KEYS.sanitySession, KEYS.sanityStatus]);
  if ((await getSettings()).member) await updateSettings({ member: false });
}

export async function accountStatus(): Promise<AccountStatus> {
  if (!accountConfigured()) return { configured: false };
  const s = await get<Session>(KEYS.sanitySession);
  if (!s) return { configured: true };
  return { ...((await get<AccountStatus>(KEYS.sanityStatus)) ?? { configured: true }), configured: true, email: s.email };
}
