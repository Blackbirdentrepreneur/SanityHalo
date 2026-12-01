// Minimal zip reader (store and deflate), enough for Office and OpenDocument files.
// Runs in the browser with DecompressionStream: no library, no network.

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

export function readEntries(view: DataView): ZipEntry[] {
  // Find the End Of Central Directory record (signature 0x06054b50), scanning back from the end.
  let eocd = -1;
  for (let i = view.byteLength - 22; i >= Math.max(0, view.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip-based file (no zip directory found).");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("Damaged file.");
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localHeaderOffset = view.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(view.buffer, view.byteOffset + p + 46, nameLen));
    entries.push({ name, method, compressedSize, localHeaderOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readEntry(buf: ArrayBuffer, e: ZipEntry): Promise<Uint8Array> {
  const view = new DataView(buf);
  const p = e.localHeaderOffset;
  if (view.getUint32(p, true) !== 0x04034b50) throw new Error("Damaged file.");
  const start = p + 30 + view.getUint16(p + 26, true) + view.getUint16(p + 28, true);
  const raw = new Uint8Array(buf, start, e.compressedSize);
  if (e.method === 0) return raw;
  if (e.method === 8) return inflateRaw(raw);
  throw new Error("This file uses an unsupported compression method.");
}


/** Every entry's text whose name matches, in archive order. */
export async function readTextEntries(buf: ArrayBuffer, match: (name: string) => boolean, maxBytes = 30_000_000): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = [];
  let total = 0;
  const dec = new TextDecoder();
  for (const e of readEntries(new DataView(buf))) {
    if (!match(e.name)) continue;
    const bytes = await readEntry(buf, e);
    total += bytes.byteLength;
    if (total > maxBytes) break; // a zip bomb or a huge workbook: check what we have
    out.push({ name: e.name, text: dec.decode(bytes) });
  }
  return out;
}
