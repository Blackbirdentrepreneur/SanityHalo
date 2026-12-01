# Security

Sanity Shield can read the pages you visit, so security reports get top priority.

## Reporting a problem

Please report security problems privately, not in a public issue:

- Use GitHub's **Report a vulnerability** button on this repository's Security tab, or
- email **hello@sanityquery.com** with "Sanity Shield security" in the subject.

Include the Sanity Shield version (Settings, bottom of the side panel), your browser and version, and the steps to reproduce. Please don't include anyone's real personal data; test card numbers like 4111 1111 1111 1111 are fine.

We'll confirm we got your report within 3 working days and keep you updated until it's fixed. We won't take legal action against good-faith research that respects users' privacy and doesn't disrupt the service.

## What counts

Especially:

- anything that lets typed or uploaded text leave the device, or reach a page or another extension
- a way for a website to read, change or hide Sanity Shield's warnings
- a way to make Sanity Shield fetch something other than the current site's own policy pages, or its two lists
- a way to change the verdict or blocklist a user receives

## What Sanity Shield promises, so you can test it

- Content scripts (`src/content/`) make no network requests; the build fails if they contain a network API.
- Typed text and file contents are never put in a message, a log or storage.
- The background worker only downloads the two lists, opens the current site's own policy pages (no cookies) and, for writers signed in to Sanity, a check of their plan that carries only their account session.
