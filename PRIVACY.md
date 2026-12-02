# Sanity Shield privacy policy

_Last updated 27 November 2026._

Sanity Shield is built so that you don't have to trust us: the code is public and every claim below can be checked in it.

## What you type

Nothing you type ever leaves your device. Sanity Shield reads text you paste or send on AI chat sites only to check it, on your computer, using fixed patterns and checksums. The scripts that do this (`src/content/`) make no network requests, and the build refuses to produce them if they contain any network call. Sanity Shield never puts typed text in a message, a log or storage.

## Manuscripts

When you protect a manuscript, Sanity Shield splits it into overlapping 8-word passages and stores a short hash of each, mixed with a random value made for your install. The text itself is discarded as soon as the hashes are made. Hashes can't be turned back into the book, and they match nothing outside your browser.

## Files you upload

When you attach a file on an AI site (by choosing it, dropping it or pasting it), Sanity Shield reads its text on your device and checks it with the same rules before the site gets it. The file is never uploaded anywhere by Sanity Shield, and its text isn't kept after the check. Images and scanned PDFs can't be read, so Sanity Shield can't check them.

## What Sanity Shield stores on your device

Your settings, private words, sites where you allowed a widget, cached policy verdicts, monthly catch counts, and, if you're on Sanity Pro and use policy change alerts, the list of reviewed sites you've visited. If you sign in with your Sanity account, it also keeps that sign-in's session (never your password) and the last plan and XP Sanity reported. All of it is in your browser's extension storage and never leaves it. Removing the extension deletes it.

## What Sanity Shield downloads

The background part of Sanity Shield makes only these requests:

1. **The AI-script blocklist** and, for Sanity Pro, **the reviewed policy list**, about once a day. Each is downloaded whole, with no cookies, so the server never learns which sites you visit.
2. **Your Sanity plan**, only if you sign in with your Sanity account in Settings → Sanity account. Your email and password go to Sanity's sign-in once; after that, about once a day, Shield asks Sanity for your plan and XP using the session. These requests carry only your account session, never anything you typed or browsed.
3. **Auto-check of a site's policy**, only if you turn Sanity Shield on for all sites. For each site you visit (for Sanity Pro, each site that isn't on the reviewed list), Sanity Shield opens that site's own privacy and terms pages from your browser, without your cookies, and checks them on your device. You're already on that site, so this tells it nothing new. Some policies only appear after the page's scripts run; for those, Sanity Shield first reads the text the page carries for its scripts, and if that isn't enough it opens the policy in a tab next to yours for a few seconds, reads it on your device and closes it. That is an ordinary visit to the site's policy page, the same as clicking its Privacy link. You can turn this off in Settings → Policy verdicts.

## Access to sites

When installed, Sanity Shield can only access the AI chat sites it protects. Reading every other site is off until you choose "Turn on for all sites", and you can turn it off again in Settings → Policy verdicts.

## Touch ID check

If you turn on "Ask for Touch ID", Sanity Shield asks for Touch ID (or your Mac's password) before anything that lowers protection. In Chrome, it creates a passkey that Chrome or iCloud Keychain keeps behind Touch ID, and stores only that passkey's public key on your device. In Safari, the Sanity Shield Mac app asks macOS directly, and the only thing passed to it is the reason shown in the prompt. Your fingerprint never reaches Sanity Shield: macOS keeps it.

## What Sanity Shield doesn't do

No analytics, no telemetry, no advertising, no AI. If anonymous usage stats are ever added, they will be off unless you turn them on.

## Limits

Sanity Shield can only act before text leaves your browser. It can't follow text once a site's server has it, and it can't stop another installed extension from reading a page (it can show you which ones are able to).

## Reading XP on Sanity's blog

Shield can open on sanityquery.com, Sanity's own site, and nowhere else for this. On a blog article that earns reading XP, it shows a small card with your reading time and how far you've scrolled, then the XP Sanity gave you. Only the background part talks to Sanity: it sends the article's address with your account session, and Sanity's server starts the timer and decides the XP. Nothing you type, and no other page, is sent. You can turn the card off in Settings → Sanity account.

## Sanity Pro

Everything that runs on your device is free, manuscripts included. Sanity's Pro plan (sanityquery.com) also unlocks the human-reviewed policy list and policy change alerts. Signing in is optional, and your plan is never connected to anything you type or the sites you visit. Signing out deletes the session from this device.

## Contact

hello@sanityquery.com
