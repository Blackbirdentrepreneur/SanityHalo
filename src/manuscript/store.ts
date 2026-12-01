import { KEYS, get, getHashSalt, getManuscripts, set } from "../shared/storage";
import type { ManuscriptRecord } from "../shared/types";
import { fingerprintManuscript, type LoadedManuscript } from "./fingerprint";

/** Fingerprint text and store only the hashes. The caller drops the text afterwards. */
export async function addManuscript(name: string, text: string, onProgress?: (done: number, total: number) => void): Promise<ManuscriptRecord> {
  // Manuscripts are checked on this device, so they're free and unlimited.
  const existing = await getManuscripts();
  const salt = await getHashSalt();
  const { hashes, wordCount } = await fingerprintManuscript(text, salt, onProgress);
  if (hashes.length === 0) throw new Error("That text is too short to fingerprint (it needs at least 8 words).");
  const record: ManuscriptRecord = {
    id: crypto.randomUUID(),
    name: name.trim() || "Untitled manuscript",
    createdAt: new Date().toISOString(),
    wordCount,
    chunkCount: hashes.length,
  };
  await set(KEYS.manuscriptHashes(record.id), hashes);
  await set(KEYS.manuscripts, [...existing, record]);
  return record;
}

export async function removeManuscript(id: string): Promise<void> {
  const existing = await getManuscripts();
  await set(KEYS.manuscripts, existing.filter((m) => m.id !== id));
  await chrome.storage.local.remove(KEYS.manuscriptHashes(id));
}

export async function renameManuscript(id: string, name: string): Promise<void> {
  const existing = await getManuscripts();
  await set(
    KEYS.manuscripts,
    existing.map((m) => (m.id === id ? { ...m, name: name.trim() || m.name } : m)),
  );
}

/** Every registered manuscript, with its passage hashes, for matching. */
export async function loadManuscriptsForMatching(): Promise<LoadedManuscript[]> {
  const records = await getManuscripts();
  const out: LoadedManuscript[] = [];
  for (const r of records) {
    const hashes = (await get<string[]>(KEYS.manuscriptHashes(r.id))) ?? [];
    out.push({ id: r.id, name: r.name, hashes: new Set(hashes) });
  }
  return out;
}
