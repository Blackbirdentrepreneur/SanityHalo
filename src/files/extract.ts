// Turns a file someone is about to upload into text, on the device, so Shield can check it with the
// same rules as typed text. Nothing is uploaded or kept: the text lives only for the check.
import { decodeXmlEntities, docxToText, textFromDocumentXml } from "./docx";
import { pdfToText } from "./pdf";
import { readTextEntries } from "./zip";

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
export const MAX_TEXT_CHARS = 3_000_000;

export type FileRead =
  | { ok: true; text: string; kind: string }
  | { ok: false; reason: "too_big" | "unsupported" | "no_text" | "unreadable"; kind: string };

const TEXT_EXT = /\.(txt|text|md|markdown|csv|tsv|json|jsonl|xml|html?|ya?ml|log|ini|cfg|conf|env|sql|rtf|eml|vcf|ics|srt|vtt|tex|js|mjs|cjs|ts|tsx|jsx|py|rb|go|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|bash|zsh|ps1|r|scala|rs|lua|pl|toml|properties|gradle)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|heic|heif|bmp|tiff?|svg|ico|avif)$/i;
const MEDIA_EXT = /\.(mp3|m4a|wav|ogg|flac|mp4|mov|webm|mkv|avi)$/i;

function ext(name: string): string {
  return name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
}

function xmlText(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<\/(text:p|text:h|a:p|w:p|row|si|table:table-row)>/g, "\n")
      .replace(/<(text:tab|w:tab|a:tab)\/>/g, "\t")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

/** RTF: drop control words and groups, keep the text. Good enough to check for data. */
export function rtfToText(rtf: string): string {
  return rtf
    .replace(/\\'([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, n: string) => String.fromCharCode((+n + 65536) % 65536))
    .replace(/\\(par|line)\b ?/g, "\n")
    .replace(/\{\\\*[^{}]*\}/g, "")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .trim();
}

function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 4096);
  let odd = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return true;
    if (b < 9 || (b > 13 && b < 32)) odd++;
  }
  return n > 0 && odd / n > 0.1;
}

export async function readFileText(file: { name: string; type?: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }): Promise<FileRead> {
  const e = ext(file.name);
  const kind = e.slice(1) || file.type || "file";
  if (file.size > MAX_FILE_BYTES) return { ok: false, reason: "too_big", kind };
  if (IMAGE_EXT.test(e) || MEDIA_EXT.test(e) || /^(image|audio|video)\//.test(file.type ?? "")) return { ok: false, reason: "unsupported", kind };
  try {
    const buf = await file.arrayBuffer();
    let text = "";
    if (/^\.(docx|docm|dotx)$/.test(e)) {
      text = await docxToText(buf);
      // Headers, footers and comments often hold names and addresses.
      const extra = await readTextEntries(buf, (n) => /^word\/(header|footer|comments|endnotes)\d*\.xml$/.test(n));
      text += "\n" + extra.map((x) => textFromDocumentXml(x.text)).join("\n");
    } else if (/^\.(xlsx|xlsm)$/.test(e)) {
      const parts = await readTextEntries(buf, (n) => n === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
      // Shared strings hold text; sheets hold numbers (card and account numbers are often stored as numbers).
      text = parts.map((p) => (p.name.includes("sharedStrings") ? xmlText(p.text) : [...p.text.matchAll(/<(?:v|t)>([^<]*)<\/(?:v|t)>/g)].map((m) => m[1]).join("\n"))).join("\n");
    } else if (/^\.(pptx|pptm)$/.test(e)) {
      const parts = await readTextEntries(buf, (n) => /^ppt\/(slides|notesSlides)\/\w+\d+\.xml$/.test(n));
      text = parts.map((p) => xmlText(p.text)).join("\n");
    } else if (/^\.(odt|ods|odp)$/.test(e)) {
      const parts = await readTextEntries(buf, (n) => n === "content.xml");
      text = parts.map((p) => xmlText(p.text)).join("\n");
    } else if (e === ".pdf" || file.type === "application/pdf") {
      text = await pdfToText(buf);
    } else {
      const bytes = new Uint8Array(buf);
      if (!TEXT_EXT.test(e) && !/^text\//.test(file.type ?? "") && looksBinary(bytes)) return { ok: false, reason: "unsupported", kind };
      text = new TextDecoder().decode(bytes);
      if (e === ".rtf") text = rtfToText(text);
    }
    text = text.slice(0, MAX_TEXT_CHARS);
    if (!text.trim()) return { ok: false, reason: "no_text", kind };
    return { ok: true, text, kind };
  } catch {
    return { ok: false, reason: "unreadable", kind };
  }
}
