// Best-effort PDF text extraction, on the device, with no library and no network.
// Handles the common cases: Flate-compressed content streams, object streams, and fonts with a
// ToUnicode map (how Word, Google Docs and browsers save PDFs). Scanned PDFs (pictures of text)
// have no text to read; the caller reports those as "couldn't check".

interface PdfObject {
  dict: string;
  stream?: Uint8Array;
}

const latin1 = new TextDecoder("latin1");

async function inflate(data: Uint8Array): Promise<Uint8Array | null> {
  for (const format of ["deflate", "deflate-raw"] as const) {
    try {
      const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      /* try the next format */
    }
  }
  return null;
}

export function ascii85(data: Uint8Array): Uint8Array {
  const text = latin1.decode(data).replace(/\s+/g, "").replace(/^<~/, "").replace(/~>.*$/, "");
  const out: number[] = [];
  let group: number[] = [];
  const flush = (n: number) => {
    while (group.length < 5) group.push(84);
    let v = 0;
    for (const d of group) v = v * 85 + d;
    const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...b.slice(0, n));
    group = [];
  };
  for (const ch of text) {
    if (ch === "z" && group.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    const d = ch.charCodeAt(0) - 33;
    if (d < 0 || d > 84) continue;
    group.push(d);
    if (group.length === 5) flush(4);
  }
  if (group.length) flush(group.length - 1);
  return new Uint8Array(out);
}

function asciiHex(data: Uint8Array): Uint8Array {
  const hex = latin1.decode(data).replace(/[^0-9a-fA-F]/g, "");
  const out = new Uint8Array(Math.ceil(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2).padEnd(2, "0"), 16);
  return out;
}

/** Decode a stream through its filter chain. Image and other non-text encodings return null. */
async function streamData(o: PdfObject): Promise<Uint8Array | null> {
  if (!o.stream) return null;
  const f = o.dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/)?.[1] ?? "";
  const filters = [...f.matchAll(/\/(\w+)/g)].map((m) => m[1]);
  let data: Uint8Array | null = o.stream;
  for (const name of filters) {
    if (!data) return null;
    if (name === "FlateDecode" || name === "Fl") data = await inflate(data);
    else if (name === "ASCII85Decode" || name === "A85") data = ascii85(data);
    else if (name === "ASCIIHexDecode" || name === "AHx") data = asciiHex(data);
    else return null; // DCT, JPX, CCITT, LZW…: images or rare encodings
  }
  return data;
}

/** Top-level "N G obj … endobj" objects, with their stream bytes. */
function parseObjects(bytes: Uint8Array, s: string): Map<number, PdfObject> {
  const objs = new Map<number, PdfObject>();
  const re = /(\d+)\s+\d+\s+obj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const num = +m[1];
    const bodyStart = m.index + m[0].length;
    const end = s.indexOf("endobj", bodyStart);
    if (end < 0) break;
    const body = s.slice(bodyStart, end);
    const si = body.search(/\bstream\r?\n/);
    if (si >= 0) {
      const dataStart = bodyStart + si + body.slice(si).match(/^stream\r?\n/)![0].length;
      const es = s.lastIndexOf("endstream", end);
      let dataEnd = es > dataStart ? es : end;
      while (dataEnd > dataStart && (s[dataEnd - 1] === "\n" || s[dataEnd - 1] === "\r")) dataEnd--;
      objs.set(num, { dict: body.slice(0, si), stream: bytes.subarray(dataStart, dataEnd) });
    } else objs.set(num, { dict: body });
    re.lastIndex = end + 6;
  }
  return objs;
}

/** Objects packed inside compressed object streams (PDF 1.5+). */
async function expandObjectStreams(objs: Map<number, PdfObject>): Promise<void> {
  for (const o of [...objs.values()]) {
    if (!/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const data = await streamData(o);
    if (!data) continue;
    const text = latin1.decode(data);
    const n = +(o.dict.match(/\/N\s+(\d+)/)?.[1] ?? 0);
    const first = +(o.dict.match(/\/First\s+(\d+)/)?.[1] ?? 0);
    const header = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) {
      const num = header[i * 2];
      const off = first + header[i * 2 + 1];
      const next = i + 1 < n ? first + header[(i + 1) * 2 + 1] : text.length;
      if (!objs.has(num)) objs.set(num, { dict: text.slice(off, next) });
    }
  }
}

type CMap = { map: Map<string, string>; bytes: number };

function hexToString(hex: string): string {
  let out = "";
  for (let i = 0; i + 3 < hex.length + 1; i += 4) {
    const code = parseInt(hex.slice(i, i + 4), 16);
    if (!isNaN(code)) out += String.fromCharCode(code);
  }
  return out;
}

export function parseCMap(text: string): CMap {
  const map = new Map<string, string>();
  let bytes = 2;
  const span = text.match(/begincodespacerange\s*<([0-9a-fA-F]+)>/);
  if (span) bytes = span[1].length / 2;
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) map.set(m[1].toLowerCase(), hexToString(m[2]));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]+>|\[[^\]]*\])/g)) {
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      const width = m[1].length;
      if (hi - lo > 5000) continue;
      if (m[3].startsWith("[")) {
        const items = [...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => hexToString(x[1]));
        items.forEach((u, i) => map.set((lo + i).toString(16).padStart(width, "0"), u));
      } else {
        const base = parseInt(m[3].slice(1, -1), 16);
        for (let c = lo; c <= hi; c++) map.set(c.toString(16).padStart(width, "0"), String.fromCharCode(base + (c - lo)));
      }
    }
  }
  return { map, bytes };
}

function decodeBytes(raw: number[], cmap: CMap | undefined): string {
  if (!cmap || !cmap.map.size) return String.fromCharCode(...raw);
  let out = "";
  for (let i = 0; i < raw.length; i += cmap.bytes) {
    const code = raw
      .slice(i, i + cmap.bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    out += cmap.map.get(code) ?? "";
  }
  return out;
}

/**
 * Text of one content stream: strings shown with Tj / TJ / ' / ". Line breaks and spaces come from where
 * the text sits on the page (Tm / Td), not from the operators, because generators such as Google Docs
 * place almost every glyph run separately.
 */
export function contentText(content: string, fonts: Map<string, CMap>): string {
  let out = "";
  let font: CMap | undefined;
  let size = 12;
  let i = 0;
  const nums: number[] = [];
  let lastName = "";
  // Text line matrix [a b c d e f] and where the previous run started.
  let tm = [1, 0, 0, 1, 0, 0];
  let lastX: number | null = null;
  let lastY: number | null = null;
  let runChars = 0;
  let moved = true;

  const place = () => {
    const x = tm[4];
    const y = tm[5];
    const unit = Math.max(1, Math.abs(size * (tm[3] || 1)));
    if (lastY !== null && Math.abs(y - lastY) > unit * 0.5) out += "\n";
    else if (lastX !== null && moved) {
      const expectedEnd = lastX + runChars * unit * 0.5;
      if ((x > expectedEnd + unit * 0.25 || x < lastX - unit * 0.5) && !/\s$/.test(out)) out += " ";
    }
    if (moved || lastX === null) {
      lastX = x;
      lastY = y;
      runChars = 0;
    }
    moved = false;
  };
  const show = (raw: number[]) => {
    place();
    let t = decodeBytes(raw, font);
    if (/\s$/.test(out)) t = t.replace(/^\s+/, "");
    out += t;
    runChars += t.length;
  };
  const translate = (tx: number, ty: number) => {
    tm = [tm[0], tm[1], tm[2], tm[3], tx * tm[0] + ty * tm[2] + tm[4], tx * tm[1] + ty * tm[3] + tm[5]];
    moved = true;
  };

  while (i < content.length) {
    const c = content[i];
    if (c === "(") {
      // literal string with escapes and balanced parentheses
      const raw: number[] = [];
      let depth = 1;
      i++;
      while (i < content.length && depth > 0) {
        const ch = content[i];
        if (ch === "\\") {
          const n = content[i + 1];
          const esc: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
          if (n in esc) {
            raw.push(esc[n]);
            i += 2;
            continue;
          }
          const oct = content.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0];
          if (oct) {
            raw.push(parseInt(oct, 8) & 255);
            i += 1 + oct.length;
            continue;
          }
          i += 2; // line continuation or unknown escape
          continue;
        }
        if (ch === "(") depth++;
        if (ch === ")" && --depth === 0) break;
        raw.push(ch.charCodeAt(0) & 255);
        i++;
      }
      i++;
      show(raw);
      continue;
    }
    if (c === "<" && content[i + 1] !== "<") {
      const end = content.indexOf(">", i);
      const hex = content.slice(i + 1, end).replace(/\s+/g, "");
      const raw: number[] = [];
      for (let k = 0; k < hex.length; k += 2) raw.push(parseInt(hex.slice(k, k + 2).padEnd(2, "0"), 16));
      show(raw);
      i = end + 1;
      continue;
    }
    if (c === "<" || c === ">") {
      i += content[i + 1] === c ? 2 : 1; // dictionary delimiters (inline images, marked content)
      continue;
    }
    if (c === "[") {
      nums.length = 0;
      i++;
      continue;
    }
    if (/[-+\d.]/.test(c)) {
      const num = content.slice(i).match(/^[-+]?\d*\.?\d+/)?.[0];
      if (!num) {
        i++;
        continue;
      }
      // A big negative kerning value inside TJ is a word gap.
      if (+num < -180 && lastX !== null && !moved) out += " ";
      nums.push(+num);
      i += num.length;
      continue;
    }
    if (c === "/") {
      lastName = content.slice(i).match(/^\/[^\s/<>[\]()]+/)?.[0] ?? "/";
      i += lastName.length;
      continue;
    }
    if (/[A-Za-z'"*]/.test(c)) {
      const op = content.slice(i).match(/^[A-Za-z'"*]+/)?.[0] ?? c;
      const n = nums.slice(-6);
      if (op === "Tf") {
        font = fonts.get(lastName);
        size = nums[nums.length - 1] ?? size;
      } else if (op === "Tm" && n.length === 6) {
        tm = n;
        moved = true;
      } else if ((op === "Td" || op === "TD") && n.length >= 2) translate(n[n.length - 2], n[n.length - 1]);
      else if (op === "T*" || op === "'" || op === '"') translate(0, -size * 1.2);
      else if (op === "BT") {
        tm = [1, 0, 0, 1, 0, 0];
        moved = true;
      }
      nums.length = 0;
      i += op.length;
      continue;
    }
    i++;
  }
  return out;
}

export async function pdfToText(buf: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buf);
  const s = latin1.decode(bytes);
  if (!s.startsWith("%PDF")) throw new Error("Not a PDF file.");
  const objs = parseObjects(bytes, s);
  await expandObjectStreams(objs);

  // Font resource names (/F1) -> font object -> ToUnicode map.
  const cmapCache = new Map<number, CMap>();
  const fontCMap = async (fontNum: number): Promise<CMap | undefined> => {
    const f = objs.get(fontNum);
    const ref = f?.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/)?.[1];
    if (!ref) return undefined;
    if (!cmapCache.has(+ref)) {
      const data = await streamData(objs.get(+ref) ?? { dict: "" });
      cmapCache.set(+ref, parseCMap(data ? latin1.decode(data) : ""));
    }
    return cmapCache.get(+ref);
  };
  const fonts = new Map<string, CMap>();
  const addFontDict = async (body: string) => {
    for (const m of body.matchAll(/(\/[^\s/<>]+)\s+(\d+)\s+\d+\s+R/g)) {
      const cm = await fontCMap(+m[2]);
      if (cm) fonts.set(m[1], cm);
    }
  };
  for (const o of objs.values()) {
    // /Font << /F1 5 0 R >> inline, or /Font 12 0 R pointing at that dictionary.
    for (const block of o.dict.matchAll(/\/Font\s*<<([^>]*)>>/g)) await addFontDict(block[1]);
    for (const ref of o.dict.matchAll(/\/Font\s+(\d+)\s+\d+\s+R/g)) await addFontDict(objs.get(+ref[1])?.dict ?? "");
  }

  let text = "";
  for (const o of objs.values()) {
    if (!o.stream || /\/Subtype\s*\/(Image|XML)|\/Type\s*\/(XRef|ObjStm|Metadata|EmbeddedFile)|\/Length1|\/FontFile/.test(o.dict)) continue;
    const data = await streamData(o);
    if (!data) continue;
    const content = latin1.decode(data);
    if (!/\bBT\b/.test(content) || /begincmap/.test(content)) continue;
    text += contentText(content, fonts) + "\n";
    if (text.length > 3_000_000) break;
  }
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
