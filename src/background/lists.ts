// Downloads the AI-script blocklist and the reviewed verdict list (both free, for everyone), whole, about once a day.
// Downloading whole lists means the server never learns which sites a user visits. The reviewed list's
// request carries only the membership token, so the server learns who is a member, never what they browse.
import bundledBlocklist from "../../data/blocklist.json";
import bundledVerdicts from "../../data/verdicts.json";
import { LIST_FILES } from "../shared/config";
import { KEYS, get, getBlocklist, getVerdictList, set } from "../shared/storage";
import type { Blocklist, VerdictList } from "../shared/types";
import type { Membership } from "./licence";

function isBlocklist(x: unknown): x is Blocklist {
  const b = x as Blocklist;
  return !!b && typeof b.version === "number" && Array.isArray(b.services) && b.services.every((s) => s.id && s.name && Array.isArray(s.domains));
}

function isVerdictList(x: unknown): x is VerdictList {
  const v = x as VerdictList;
  return !!v && typeof v.version === "number" && typeof v.sites === "object" && v.sites !== null;
}

async function download(url: string, token?: string): Promise<unknown> {
  // No cookies, no referrer: the request says nothing about the user.
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const res = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", headers });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

/** Make sure some list is always present: the stored one, or the copy bundled with the extension. */
export async function ensureLists(): Promise<void> {
  if (!(await getBlocklist())) await set(KEYS.blocklist, bundledBlocklist);
  if (!(await getVerdictList())) await set(KEYS.verdicts, bundledVerdicts);
}

/** Returns the previous verdict list when a new one was stored (for change alerts). */
export async function refreshLists(member: Membership): Promise<{ previous?: VerdictList; next?: VerdictList }> {
  const out: { previous?: VerdictList; next?: VerdictList } = {};
  try {
    const b = await download(LIST_FILES.blocklist);
    if (isBlocklist(b)) await set(KEYS.blocklist, b);
  } catch (e) {
    console.info("[Sanity Halo] blocklist not refreshed:", String(e));
  }
  if (!member.active) {
    await set(KEYS.listsUpdatedAt, new Date().toISOString());
    return out;
  }
  try {
    const v = await download(LIST_FILES.verdicts, member.token);
    if (isVerdictList(v)) {
      out.previous = await getVerdictList();
      if (!out.previous || out.previous.generatedAt !== v.generatedAt) {
        await set(KEYS.verdicts, v);
        out.next = v;
      }
    }
  } catch (e) {
    console.info("[Sanity Halo] verdict list not refreshed:", String(e));
  }
  await set(KEYS.listsUpdatedAt, new Date().toISOString());
  return out;
}

export async function lastListUpdate(): Promise<string | undefined> {
  return get<string>(KEYS.listsUpdatedAt);
}
