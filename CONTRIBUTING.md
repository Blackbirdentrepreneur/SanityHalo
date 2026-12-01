# Contributing to Sanity Shield

Thanks for helping. Sanity Shield's job is to keep what people type from reaching AI without their say-so, so every change is judged first on whether it keeps that promise.

## Ground rules

- **Nothing a user types or uploads leaves their device.** Code in `src/content/` must never make a network request or put typed text in a message. `bun run build` fails if a content script contains a network API: never weaken that check.
- **No AI in Sanity Shield.** Detection is rules, checksums and hashes.
- **Every policy flag quotes its exact clause.** Never show or publish a flag without one, and never call a site "safe".
- **Never use real personal data** in tests, issues or screenshots. Use test card numbers (4111 1111 1111 1111), `example.com` addresses and fake keys.

## Getting set up

```sh
bun install
bun run build        # builds dist/
bun test tests       # unit tests
bun run test:e2e     # end-to-end in Chromium (npx playwright install chromium once)
cd server && python3 -m pytest tests
```

Load `dist/` in `chrome://extensions` with **Load unpacked**. After rebuilding, reload the extension *and* any open tabs.

## Common changes

- **An AI site changed its page:** fix its selectors in `src/content/ai-sites.ts` only.
- **A policy rule is wrong:** edit `data/policy-rules.json` (shared with the server crawler) and add the sentence to `tests/fixtures/policy-cases.json`; both test suites read it.
- **A tracker or AI widget is missing:** add it to `data/blocklist.json` with its domains.

## Pull requests

Keep each pull request to one change, explain what it fixes and how you tested it, and include a test when you can. Changes to `src/content/`, the manifest's permissions, or anything that touches the network get an extra review.
