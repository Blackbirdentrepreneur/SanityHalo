// Sanity Shield design tokens: the sanityquery.com look (src/components/landing-o5/o5.css on the website
// and its dark theme). White ground, Nunito Black, ink brown, halo yellow with a chunky bottom edge, cream
// highlights. The "inv" tokens are the dark header and page bar; in dark mode they flip to white for contrast.
// The extension never loads web fonts, so Nunito is used if installed, else the system's rounded face.

export type Theme = "light" | "dark";
export type ThemeSetting = "auto" | Theme;

export const LIGHT = `
  --bg: #ffffff; --card: #ffffff; --ink: #231a15; --ink-2: #3a2e26; --muted: #6b5e55;
  --line: #e4e4e7; --line-soft: #f0f0f2; --input: #e4e4e7; --fill: #f4f4f5; --fill-2: #ececee;
  --primary: #f6c945; --primary-ink: #231a15; --primary-edge: #d9a914;
  --yellow: #f6c945; --yellow-edge: #d9a914; --yellow-ink: #231a15; --halo: #f4c430;
  --cream: #fff7d6; --cream-ink: #7a5b00; --cream-line: #efd57a; --gold: #8a6a00; --gold-hover: #6b5200;
  --green-bg: #e3f4e8; --green-ink: #1b5e30; --green-line: #2e9e4f;
  --red-bg: #fde8e7; --red-ink: #a3261f; --red-line: #f3b6b2;
  --focus: #7b3fe4; --radius: 14px; --shadow: 0 16px 40px rgba(35, 26, 21, 0.16); --float-shadow: 0 16px 40px rgba(35, 26, 21, 0.22);
  --inv-bg: #231a15; --inv-ink: #ffffff; --inv-muted: #e4d9cf; --inv-accent: #f6c945; --inv-kicker: #f4c430;
  --inv-fill: #3a2e26; --inv-line: #4a3c32; --inv-shield: #ffffff; --inv-halo: #f4c430; --inv-shadow: 0 16px 40px rgba(35, 26, 21, 0.28);
`;

export const DARK = `
  --bg: #17120f; --card: #211a16; --ink: #ece6e2; --ink-2: #ded5ce; --muted: #b7aca4;
  --line: #3a302a; --line-soft: #3a302a; --input: #4a3c32; --fill: #2b231e; --fill-2: #332a24;
  --primary: #f6c945; --primary-ink: #231a15; --primary-edge: #d9a914;
  --yellow: #f6c945; --yellow-edge: #d9a914; --yellow-ink: #231a15; --halo: #f4c430;
  --cream: #373115; --cream-ink: #f0c442; --cream-line: #60542a; --gold: #f0c742; --gold-hover: #ffe08a;
  --green-bg: #1d2f22; --green-ink: #61d184; --green-line: #345653;
  --red-bg: #371715; --red-ink: #de5b54; --red-line: #5e2f2c;
  --focus: #b48cff; --radius: 14px; --shadow: 0 16px 40px rgba(0, 0, 0, 0.5); --float-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
  --inv-bg: #ffffff; --inv-ink: #231a15; --inv-muted: #6b5e55; --inv-accent: #8a6a00; --inv-kicker: #8a6a00;
  --inv-fill: #f4f4f5; --inv-line: #e4e4e7; --inv-shield: #231a15; --inv-halo: #d9a914; --inv-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
`;

/** Kept for code shared with Shield: the light theme is the default. */
export const THEME = LIGHT;

/** Chips inside the header/bar always use the light chip colors: they sit on dark ink or on white. */
export const CHIPS_ON_INV = `
  --chip-red-bg: #fde8e7; --chip-red-ink: #a3261f; --chip-red-line: #f3b6b2;
  --chip-cream-bg: #fff7d6; --chip-cream-ink: #7a5b00; --chip-cream-line: #efd57a;
  --chip-green-bg: #e3f4e8; --chip-green-ink: #1b5e30; --chip-green-line: #2e9e4f;
`;

export const FONT_STACK = `Nunito, ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif`;
export const MONO_STACK = `ui-monospace, SFMono-Regular, monospace`;

export function resolveTheme(setting: ThemeSetting | undefined): Theme {
  if (setting === "light" || setting === "dark") return setting;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** The shield with its halo. The overlay's CSS colors it: inv tokens on the bar and peek, ink on cards. */
export const MARK_SVG = (size = 26) =>
  `<svg class="shield" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true"><ellipse class="halo" cx="16" cy="5.5" rx="9" ry="2.8" fill="none" stroke-width="2.6"></ellipse><path class="body" d="M16 10 6.5 13.5v6c0 5.4 4 9 9.5 10.5 5.5-1.5 9.5-5.1 9.5-10.5v-6z"></path></svg>`;
