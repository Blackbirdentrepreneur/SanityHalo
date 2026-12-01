// Renders src/assets/icons/shield.svg to the PNG sizes Chrome needs. Run: node scripts/icons.mjs
import sharp from "sharp";
import { readFileSync } from "node:fs";
const svg = readFileSync(new URL("../src/assets/icons/shield.svg", import.meta.url));
for (const size of [16, 32, 48, 128]) {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(new URL(`../src/assets/icons/icon-${size}.png`, import.meta.url).pathname);
}
console.log("icons written");
