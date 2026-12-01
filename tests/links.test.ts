import { describe, expect, test } from "bun:test";
import { htmlToText, unwrapShadowTemplates } from "../src/policy/analyze";
import { isPolicyPage, looksLikePolicyLink } from "../src/policy/links";
import { sameOwner } from "../src/shared/settings";
import { kindOf } from "../src/background/autoscan";

const L = (text: string, url: string) => looksLikePolicyLink(text, new URL(url));

describe("policy links", () => {
  test("finds real policy links", () => {
    expect(L("Privacy Policy", "https://www.reddit.com/policies/privacy-policy")).toBe(true);
    expect(L("User Agreement", "https://redditinc.com/policies/user-agreement")).toBe(true);
    expect(L("Terms", "https://example.com/terms")).toBe(true);
    expect(L("Legal", "https://example.com/legal/")).toBe(true);
    expect(L("Privacy", "https://example.com/p/123")).toBe(true);
    expect(L("Your Privacy Choices", "https://example.com/privacy-choices")).toBe(true);
  });
  test("ignores posts and communities that merely contain the words", () => {
    expect(L("r/LegalAdviceUK", "https://www.reddit.com/r/LegalAdviceUK/")).toBe(false);
    expect(L("Gas man fiddled with our gas and we've not had to pay", "https://www.reddit.com/r/LegalAdviceUK/comments/1y43i95/gas_man/")).toBe(false);
    expect(L("Legal advice about my landlord's terms", "https://example.com/forum/legal-terms-question")).toBe(false);
    expect(L("Cookie settings", "https://example.com/privacy/cookies")).toBe(false);
  });
  test("recognises a policy page", () => {
    expect(isPolicyPage(new URL("https://www.reddit.com/policies/privacy-policy"), "Reddit Privacy Policy")).toBe(true);
    expect(isPolicyPage(new URL("https://www.reddit.com/r/LegalAdviceUK/"), "Legal Advice UK")).toBe(false);
  });
});

describe("declarative shadow DOM", () => {
  test("keeps content inside shadowroot templates, drops ordinary templates", () => {
    const html = `<html lang="en"><body><main><policy-page><template shadowrootmode="open"><section>
      <p>We may use the content you post on our platform to train our artificial intelligence models and improve our services.</p>
      <template><p>HIDDEN template text</p></template>
      </section></template></policy-page>
      <p>${"This policy explains what information we collect about you and how we use it. ".repeat(8)}</p></main></body></html>`;
    const t = htmlToText(html, "https://x.test/privacy").text;
    expect(t).toContain("to train our artificial intelligence models");
    expect(t).not.toContain("HIDDEN");
  });
  test("nesting", () => {
    expect(unwrapShadowTemplates('a<template shadowrootmode="open">b<template>c<template>d</template>e</template>f</template>g').replace(/\s+/g, "")).toBe("abfg");
  });
});

describe("policy text carried in page data", () => {
  const prose =
    "We may use the content you post on our services to train our artificial intelligence models and to improve our features.";
  test("reads a Next.js-style data block when the HTML is an empty shell", () => {
    const data = { props: { pageProps: { body: `<h2>How we use data</h2><p>${prose}</p><p>You can opt out of AI training in <a href=\"/settings/ai\">settings</a> at any time you like.</p>` } } };
    const html = `<html lang="en"><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>
      <script>window.cfg = {"cdn":"https://cdn.x.test/assets/app-3f7a9c1e2b4d5f6a7b8c9d0e1f2a3b4c5d6e7f8a.js?v=1234567890"};</script></body></html>`;
    const page = htmlToText(html, "https://x.test/privacy");
    expect(page.text).toContain(prose);
    expect(page.text).not.toContain("cdn.x.test");
    expect(page.links).toContain("https://x.test/settings/ai");
  });
  test("reads JSON escaped inside a JavaScript string", () => {
    const inner = JSON.stringify({ text: prose });
    const html = `<html><body><div id="app"></div><script>self.__data = ${JSON.stringify(inner)};</script></body></html>`;
    expect(htmlToText(html, "https://x.test/").text).toContain(prose);
  });
  test("leaves normal pages alone", () => {
    const html = `<html><body><main><p>${"Visible policy text about how we use your information and your choices. ".repeat(10)}</p></main><script>var s = "${prose}";</script></body></html>`;
    expect(htmlToText(html, "https://x.test/").text).not.toContain("train our artificial");
  });
});

describe("disclaimers, AI notices and sister domains", () => {
  const u = (s: string) => new URL(s);
  test("website disclaimer", () => expect(looksLikePolicyLink("Website Disclaimer", u("https://a.com/disclaimer"))).toBe(true));
  test("disclaimer path", () => expect(looksLikePolicyLink("Read more", u("https://a.com/legal/disclaimers"))).toBe(true));
  test("AI disclosure", () => expect(looksLikePolicyLink("AI Disclosure", u("https://a.com/x"))).toBe(true));
  test("use of AI", () => expect(looksLikePolicyLink("Our use of AI", u("https://a.com/x"))).toBe(true));
  test("twitch: legal.twitch.com belongs to twitch.tv", () => expect(sameOwner("legal.twitch.com", "twitch.tv")).toBe(true));
  test("subdomain of the same site", () => expect(sameOwner("legal.yahoo.com", "mail.yahoo.com")).toBe(true));
  test("another company doesn't", () => expect(sameOwner("policies.google.com", "youtube.com")).toBe(false));
  test("disclaimer kind", () => expect(kindOf("https://a.com/legal/disclaimer")).toBe("disclaimer"));
});
