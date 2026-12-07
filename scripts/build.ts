// Build the extension into dist/. Run with Bun: `bun run build` (add --watch to rebuild on change).
// Output is not minified on purpose: anyone can read exactly what Halo runs.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, watch } from "node:fs";
import { join } from "node:path";
import { aiMatchPatterns } from "../src/content/ai-sites";

const root = join(import.meta.dir, "..");
const SAFARI = process.argv.includes("--safari");
// Sanity's own site: Halo shows the reading XP its blog articles earn (content/xp-watch.ts).
const SANITY_SITE = ["https://sanityquery.com/*", "https://www.sanityquery.com/*"];
// Safari gets its own folder: the Xcode project in safari/ points at dist-safari/.
const out = join(root, SAFARI ? "dist-safari" : "dist");

// Anything that can reach the network. Content scripts must contain none of these.
const NETWORK_APIS = [/\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /sendBeacon/, /\bEventSource\b/, /importScripts/, /new\s+Image\s*\(/, /RTCPeerConnection/];

async function bundle(entrypoints: string[], format: "esm" | "iife", outdir: string) {
  const res = await Bun.build({
    entrypoints: entrypoints.map((e) => join(root, e)),
    outdir,
    target: "browser",
    format,
    minify: false,
    sourcemap: "none",
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.BROWSER": SAFARI ? '"safari"' : '"chrome"',
      // Sanity's server and its public key, for the Sanity Pro sign-in (see .env.example). Not secrets.
      "process.env.SANITY_SUPABASE_URL": JSON.stringify(process.env.SANITY_SUPABASE_URL ?? ""),
      "process.env.SANITY_SUPABASE_KEY": JSON.stringify(process.env.SANITY_SUPABASE_KEY ?? ""),
    },
    naming: "[name].[ext]",
  });
  if (!res.success) {
    for (const l of res.logs) console.error(l);
    throw new Error("build failed");
  }
}

export async function build() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "content"), { recursive: true });

  await bundle(["src/background/index.ts"], "esm", out);
  await bundle(["src/content/ai-guard.ts", "src/content/page-watch.ts", "src/content/picker-bridge.ts", "src/content/xp-watch.ts"], "iife", join(out, "content"));
  await bundle(["src/popup/main.tsx"], "esm", join(out, "_popup"));
  await bundle(["src/options/main.tsx"], "esm", join(out, "_options"));
  await bundle(["src/confirm/main.tsx"], "esm", join(out, "_confirm"));

  // Flatten page bundles: popup.js/css, options.js/css next to their html.
  for (const page of ["popup", "options", "confirm"]) {
    cpSync(join(out, `_${page}`, "main.js"), join(out, `${page}.js`));
    try {
      cpSync(join(out, `_${page}`, "main.css"), join(out, `${page}.css`));
    } catch {
      writeFileSync(join(out, `${page}.css`), "");
    }
    rmSync(join(out, `_${page}`), { recursive: true });
    cpSync(join(root, `src/${page}/${page}.html`), join(out, `${page}.html`));
  }
  // background.js is the background bundle's default name: index.js
  cpSync(join(out, "index.js"), join(out, "background.js"));
  rmSync(join(out, "index.js"));

  mkdirSync(join(out, "icons"), { recursive: true });
  for (const s of [16, 32, 48, 128]) cpSync(join(root, `src/assets/icons/icon-${s}.png`), join(out, `icons/icon-${s}.png`));

  const manifest = JSON.parse(readFileSync(join(root, "src/manifest.json"), "utf8"));
  manifest.content_scripts[0].matches = aiMatchPatterns();
  manifest.content_scripts[1].matches = aiMatchPatterns();
  manifest.content_scripts[2].matches = aiMatchPatterns();
  // Installing asks only for the AI chat sites and the list server. Every other site is opt-in
  // (optional_host_permissions). The e2e tests can't click a permission prompt, so their build asks for all sites up front.
  manifest.host_permissions = process.argv.includes("--all-sites")
    ? ["http://*/*", "https://*/*"]
    : [...aiMatchPatterns(), ...SANITY_SITE, "https://lists.black-bird.cc/*"];
  manifest.version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  if (SAFARI) {
    // Safari has no notifications or management API: drop those permissions so it doesn't warn about them.
    // It gets nativeMessaging instead: the Touch ID check goes through the Halo Mac app.
    manifest.permissions = [...manifest.permissions.filter((p: string) => p !== "notifications"), "nativeMessaging"];
    delete manifest.optional_permissions;
    // Safari may grant all-site access as "<all_urls>" rather than the two patterns, so it can be asked for both ways.
    manifest.optional_host_permissions = [...(manifest.optional_host_permissions ?? []), "<all_urls>"];
  }
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));

  // Trust check: the scripts that read text fields must not be able to make a request.
  for (const f of ["content/ai-guard.js", "content/page-watch.js", "content/picker-bridge.js", "content/xp-watch.js"]) {
    const code = readFileSync(join(out, f), "utf8");
    const hit = NETWORK_APIS.find((re) => re.test(code));
    if (hit) throw new Error(`${f} contains a network API (${hit}). Content scripts must make no requests.`);
  }
  console.log(`Built ${SAFARI ? "dist-safari" : "dist"}/ (content scripts verified network-free)`);
}

if (import.meta.main) {
  await build();
  if (process.argv.includes("--watch")) {
    let t: ReturnType<typeof setTimeout> | undefined;
    watch(join(root, "src"), { recursive: true }, () => {
      clearTimeout(t);
      t = setTimeout(() => build().catch((e) => console.error(e.message)), 150);
    });
    console.log("Watching src/ …");
  }
}
