# CLAUDE.md

- The golden rule: nothing a user types leaves the device. Code in `src/content/` must never make a network request or put typed text in a message. `bun run build` fails if it does; never weaken that check.
- Detection is rules, checksums and hashes only. No AI anywhere in v1.
- Policy flags must always carry the exact clause. Never show or publish a flag without one, and never call a site "safe".
- Keyword rules live in `data/policy-rules.json` and are shared with `server/`. Add a case to `tests/fixtures/policy-cases.json` with every rule change; both test suites read it.
- AI-site selectors break when sites redesign. Fix them in `src/content/ai-sites.ts` only.
- Secrets: none belong in this repo. Server scripts read them from the environment.
