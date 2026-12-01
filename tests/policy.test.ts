import { describe, expect, test } from "bun:test";
import casesJson from "./fixtures/policy-cases.json";
import { analyzePolicy, classifySentence, clauseLink, htmlToText, levelsOf, looksEnglish, policySilentOnAi, sentences } from "../src/policy/analyze";

describe("classifySentence", () => {
  const cases = (casesJson as { cases: [string, string | null][] }).cases;
  for (const [s, want] of cases) test(s.slice(0, 50), () => expect(classifySentence(s)).toBe(want as never));
});

const HTML = `<!doctype html><html lang="en"><head><title>Privacy Policy &amp; Terms</title><script>var x="train AI on user data";</script></head>
<body><nav>Home | AI features</nav><main>
<h1>Privacy Policy</h1>
<p>This policy explains how we collect, use and share information about you when you use our services and website.</p>
<p>We may use the content you post, such as stories and comments, to train our artificial intelligence models. You can opt out of AI training in your <a href="/settings/ai">account settings</a>.</p>
<p>We share your email address with our payment processor so we can bill you each month for the plan you chose.</p>
</main><footer>© 2026 Example</footer></body></html>`;

describe("analyzePolicy", () => {
  test("extracts main text, quotes exact clauses and keeps the opt-out link", () => {
    const page = htmlToText(HTML, "https://example.test/privacy");
    expect(page.lang).toBe("en");
    expect(page.title).toBe("Privacy Policy & Terms");
    expect(page.text).not.toContain("var x");
    const flags = analyzePolicy(page, "https://example.test/privacy");
    expect(flags.map((f) => f.category)).toEqual(["trains_ai", "opt_out"]);
    expect(flags[0].quote).toBe("We may use the content you post, such as stories and comments, to train our artificial intelligence models.");
    expect(flags[1].link).toBe("https://example.test/settings/ai");
    expect(page.text).toContain(flags[0].quote);
  });
  test("levels and says-vs-does", () => {
    const v = { site: "x", reviewed: false, checkedAt: "", policies: [], flags: [] };
    expect(levelsOf(v)).toEqual(["none"]);
    expect(policySilentOnAi(v)).toBe(true);
    expect(levelsOf({ ...v, problem: "not_english" })).toEqual(["unknown"]);
    expect(policySilentOnAi({ ...v, flags: [{ category: "trains_ai", quote: "q", url: "u" }] })).toBe(false);
  });
  test("english check", () => {
    expect(looksEnglish("x", "fr")).toBe(false);
    expect(looksEnglish("Nous utilisons vos données ".repeat(30))).toBe(false);
  });
  test("clause link uses a text fragment", () => {
    expect(clauseLink("https://a.test/p#top", "We may use the content you post to train our models.")).toBe(
      "https://a.test/p#:~:text=We%20may%20use%20the%20content,to%20train%20our%20models.",
    );
  });
});

test("a sentence wrapped across lines is one sentence (DeepSeek)", () => {
  const text = "Sources for us, as necessary to provide certain functions, such as storage, content delivery,\nfoundation model training and optimization, analytics, customer and technical support.\nContact us.";
  expect(sentences(text)[0]).toBe("Sources for us, as necessary to provide certain functions, such as storage, content delivery, foundation model training and optimization, analytics, customer and technical support.");
  const items = "Don't do these things:\nphishing\ncreating fake accounts or content\nmisleading others into thinking that generative AI content was created by a human";
  expect(sentences(items).at(-1)).not.toContain("phishing");
});
