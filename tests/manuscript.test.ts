import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { docxToText } from "../src/files/docx";
import { fingerprintManuscript, matchManuscripts, normalise, tokenize } from "../src/manuscript/fingerprint";

const BOOK =
  "The lighthouse at Corran Point had not been lit in forty years, but on the night Mara arrived it burned like a second moon. " +
  "She stood on the ferry rail with her brother and counted the beats of the lamp, one, two, three, as if it were a heart. " +
  "Nobody in the village would say who had climbed the stairs, and nobody would say who had paid for the oil.";

describe("normalise", () => {
  test("lowercase, no punctuation, single spaces", () => {
    expect(normalise("  Don't   STOP—now, Mara!  ")).toBe("dont stop now mara");
  });
});

describe("matching", () => {
  test("3+ matching 8-word chunks triggers; reformatting doesn't hide it", async () => {
    const { hashes } = await fingerprintManuscript(BOOK, "salt");
    const ms = [{ id: "1", name: "Luminary", hashes: new Set(hashes) }];
    const pasted = "Can you edit this?\n\nTHE LIGHTHOUSE at Corran Point had not been lit in forty years... but on the night Mara arrived";
    const [m] = await matchManuscripts(pasted, ms, "salt");
    expect(m.name).toBe("Luminary");
    expect(m.matches).toBeGreaterThanOrEqual(3);
    // ranges cover the copied passage, not the question
    expect(pasted.slice(m.ranges[0][0], m.ranges[0][1]).startsWith("THE LIGHTHOUSE")).toBe(true);
  });
  test("short quotes and reworded text don't match", async () => {
    const { hashes } = await fingerprintManuscript(BOOK, "salt");
    const ms = [{ id: "1", name: "Luminary", hashes: new Set(hashes) }];
    expect(await matchManuscripts("the lighthouse at Corran Point had not been", ms, "salt")).toHaveLength(0);
    expect(await matchManuscripts("Corran Point's lighthouse had been dark for four decades until Mara came.", ms, "salt")).toHaveLength(0);
  });
  test("a different salt matches nothing", async () => {
    const { hashes } = await fingerprintManuscript(BOOK, "salt-a");
    expect(await matchManuscripts(BOOK, [{ id: "1", name: "x", hashes: new Set(hashes) }], "salt-b")).toHaveLength(0);
  });
  test("tokens keep offsets", () => {
    expect(tokenize("Hi, you")[1]).toEqual({ word: "you", start: 4, end: 7 });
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
