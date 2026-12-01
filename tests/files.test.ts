import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { readFileText } from "../src/files/extract";
import { scanText } from "../src/detect";
import { docxToText } from "../src/files/docx";

function fixture(name: string, type = "") {
  const buf = readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return { name, type, size: buf.byteLength, arrayBuffer: async () => ab };
}
const ALL = { groups: {}, entropyCheck: true, customWords: [] };
async function types(name: string) {
  const r = await readFileText(fixture(name));
  if (!r.ok) throw new Error(`${name}: ${r.reason}`);
  return { text: r.text, found: scanText(r.text, ALL).map((f) => f.type) };
}

describe("reading files to check before upload", () => {
  test("PDF with standard fonts (compressed, two pages)", async () => {
    const { text, found } = await types("statement.pdf");
    expect(text).toContain("Card on file: 4111 1111 1111 1111");
    expect(found).toEqual(expect.arrayContaining(["email", "card", "iban"]));
  });
  test("PDF with an embedded font and a ToUnicode map", async () => {
    const { text, found } = await types("unicode.pdf");
    expect(text).toContain("Café notes");
    expect(found).toContain("phone");
  });
  test("Excel keeps numbers stored as numbers", async () => {
    expect((await types("cards.xlsx")).found).toEqual(expect.arrayContaining(["card", "email"]));
  });
  test("PowerPoint", async () => {
    expect((await types("deck.pptx")).found).toContain("api_key");
  });
  test("Word", async () => {
    expect((await types("sample.docx")).text).toContain("Corran Point");
  });
  test("RTF", async () => {
    const { text, found } = await types("notes.rtf");
    expect(text).toContain("Café");
    expect(found).toContain("password");
  });
  test("plain text and unknown binary", async () => {
    const t = { name: "x.csv", type: "text/csv", size: 20, arrayBuffer: async () => new TextEncoder().encode("a@b.co,1\n").buffer };
    expect((await readFileText(t)).ok).toBe(true);
    const bin = { name: "blob.bin", type: "", size: 8, arrayBuffer: async () => new Uint8Array([0, 1, 2, 3, 0, 5, 6, 7]).buffer };
    expect(await readFileText(bin)).toEqual({ ok: false, reason: "unsupported", kind: "bin" });
    const img = { name: "id.jpg", type: "image/jpeg", size: 8, arrayBuffer: async () => new ArrayBuffer(8) };
    expect((await readFileText(img)).ok).toBe(false);
  });
});

import { contentText, parseCMap } from "../src/files/pdf";

describe("PDF layout like Google Docs (Skia): one BT block per run, glyphs placed with Td", () => {
  test("digits placed one by one still read as one number, spaces kept", () => {
    // ToUnicode: 0003 = space, 0014 = "1", 0017 = "4", 0030 = "M", 005C = "y"
    const cmap = parseCMap("begincodespacerange <0000> <FFFF> endcodespacerange 5 beginbfchar <0003> <0020> <0014> <0031> <0017> <0034> <0030> <004D> <005C> <0079> endbfchar");
    const fonts = new Map([["/F4", cmap]]);
    const content = `
BT /F4 16 Tf 1 0 0 -1 0 .52 Tm 0 -14.48 Td <0030005C> Tj ET
BT /F4 16 Tf 1 0 0 -1 0 .52 Tm 21.3 -14.48 Td <0003> Tj ET
BT /F4 16 Tf 1 0 0 -1 0 .52 Tm 61.34 -14.48 Td <00170014> Tj 16.6 0 Td <0014> Tj 7.71 0 Td <0014> Tj ET
BT /F4 16 Tf 1 0 0 -1 0 .52 Tm 94.56 -14.48 Td <0003> Tj ET
BT /F4 16 Tf 1 0 0 -1 0 .52 Tm 99.0 -14.48 Td <0014> Tj 7.71 0 Td <0014> Tj 7.71 0 Td <0014> Tj 7.71 0 Td <0014> Tj ET
BT /F4 16 Tf 1 0 0 -1 0 .52 Tm 0 -40 Td <0030005C> Tj ET`;
    expect(contentText(content, fonts)).toBe("My 4111 1111\nMy");
  });
});

describe("docx", () => {
  test("reads paragraphs, entities, tabs; skips deleted text", async () => {
    const buf = readFileSync(new URL("./fixtures/sample.docx", import.meta.url));
    const text = await docxToText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    expect(text).toBe(
      "Chapter One\nThe lighthouse at Corran Point had not been lit in forty years, but on the night Mara arrived it burned like a second moon.\nShe & her brother watched it\tfrom the ferry rail.",
    );
  });
});
