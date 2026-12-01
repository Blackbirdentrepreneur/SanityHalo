// Reads the text of a .docx file entirely in the browser. A .docx is a zip archive;
// the body text lives in word/document.xml. No library and no network needed.
import { readEntries, readEntry } from "./zip";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? _;
  });
}

/** Plain text from WordprocessingML: one line per paragraph. Deleted (tracked) text is skipped. */
export function textFromDocumentXml(xml: string): string {
  const body = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, "");
  const paragraphs = body.split(/<\/w:p>/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    let line = "";
    for (const m of para.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) {
      if (m[1] !== undefined) line += decodeXmlEntities(m[1]);
      else if (m[0] === "<w:tab/>") line += "\t";
      else line += "\n";
    }
    if (line.trim()) lines.push(line);
  }
  return lines.join("\n");
}

export async function docxToText(buf: ArrayBuffer): Promise<string> {
  const entries = readEntries(new DataView(buf));
  const doc = entries.find((e) => e.name === "word/document.xml");
  if (!doc) throw new Error("This file has no Word document body.");
  const xml = new TextDecoder().decode(await readEntry(buf, doc));
  // Footnotes are part of the document too.
  const notes = entries.find((e) => e.name === "word/footnotes.xml");
  const notesText = notes ? textFromDocumentXml(new TextDecoder().decode(await readEntry(buf, notes))) : "";
  return [textFromDocumentXml(xml), notesText].filter(Boolean).join("\n");
}
