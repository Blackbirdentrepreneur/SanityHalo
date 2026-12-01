// Manuscript fingerprinting. Text is normalised (lowercase, no punctuation, single spaces),
// split into overlapping 8-word chunks, and each chunk is hashed with SHA-256 (truncated).
// Only the hashes are stored. The original text is never kept.

export const CHUNK_WORDS = 8;
export const MATCH_THRESHOLD = 3;
const HASH_HEX_CHARS = 16; // 64 bits: collisions between unrelated chunks are negligible at book scale

export interface Token {
  word: string;
  start: number;
  end: number;
}

const WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

/** Words in reading order with their character offsets. Lowercased; apostrophes dropped ("Don't" -> "dont"). */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    out.push({ word: m[0].toLowerCase().replace(/['’]/g, ""), start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

export function normalise(text: string): string {
  return tokenize(text)
    .map((t) => t.word)
    .join(" ");
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashChunk(salt: string, chunk: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}|${chunk}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(digest).slice(0, HASH_HEX_CHARS);
}

/** Hashes of every overlapping 8-word window, in order. Texts under 8 words have none. */
export async function chunkHashes(tokens: Token[], salt: string, onProgress?: (done: number, total: number) => void): Promise<string[]> {
  const total = Math.max(0, tokens.length - CHUNK_WORDS + 1);
  const out: string[] = new Array(total);
  const BATCH = 2000;
  for (let i = 0; i < total; i += BATCH) {
    const jobs: Promise<void>[] = [];
    for (let j = i; j < Math.min(total, i + BATCH); j++) {
      const chunk = tokens
        .slice(j, j + CHUNK_WORDS)
        .map((t) => t.word)
        .join(" ");
      jobs.push(hashChunk(salt, chunk).then((h) => void (out[j] = h)));
    }
    await Promise.all(jobs);
    onProgress?.(Math.min(total, i + BATCH), total);
  }
  return out;
}

/** Fingerprint a whole manuscript: the unique set of chunk hashes, plus its word count. */
export async function fingerprintManuscript(text: string, salt: string, onProgress?: (done: number, total: number) => void) {
  const tokens = tokenize(text);
  const hashes = await chunkHashes(tokens, salt, onProgress);
  return { hashes: [...new Set(hashes)], wordCount: tokens.length };
}

export interface ManuscriptMatch {
  id: string;
  name: string;
  /** Distinct matching chunks. */
  matches: number;
  /** Character ranges in the scanned text covered by matching chunks (merged). */
  ranges: [number, number][];
}

export interface LoadedManuscript {
  id: string;
  name: string;
  hashes: Set<string>;
}

/** Count matching chunks per manuscript; report those at or over the threshold. */
export async function matchManuscripts(text: string, manuscripts: LoadedManuscript[], salt: string, threshold = MATCH_THRESHOLD): Promise<ManuscriptMatch[]> {
  if (!manuscripts.length) return [];
  const tokens = tokenize(text);
  if (tokens.length < CHUNK_WORDS) return [];
  const hashes = await chunkHashes(tokens, salt);
  const results: ManuscriptMatch[] = [];
  for (const ms of manuscripts) {
    const hit = new Set<string>();
    const spans: [number, number][] = [];
    hashes.forEach((h, i) => {
      if (ms.hashes.has(h)) {
        hit.add(h);
        spans.push([tokens[i].start, tokens[i + CHUNK_WORDS - 1].end]);
      }
    });
    if (hit.size >= threshold) results.push({ id: ms.id, name: ms.name, matches: hit.size, ranges: mergeRanges(spans) });
  }
  return results.sort((a, b) => b.matches - a.matches);
}

export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}
