/**
 * Renders the store and social banner graphics from scripts/store/banner.html with headless
 * Chrome, so they stay in step with the icon artwork in assets/ and are reproducible.
 *
 * Outputs:
 *   public/og-image.png                       1200×630  Open Graph / Twitter share card
 *   docs/store/play-feature-graphic.png       1024×500  Google Play feature graphic (required)
 *
 * Usage: npm run store:graphics
 * Set CHROME_PATH if Chrome is not at the default macOS location.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TEMPLATE = pathToFileURL(join(ROOT, "scripts/store/banner.html")).href;
const CHROME =
  process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

/** Every graphic this script owns: output path relative to the repo root, and exact size. */
const TARGETS = [
  { out: "public/og-image.png", width: 1200, height: 630 },
  { out: "docs/store/play-feature-graphic.png", width: 1024, height: 500 },
];

if (!existsSync(CHROME)) {
  throw new Error(`Chrome not found at ${CHROME}. Set CHROME_PATH to a Chrome or Chromium binary.`);
}

for (const { out, width, height } of TARGETS) {
  const dest = join(ROOT, out);
  const raw = `${dest}.raw.png`;
  mkdirSync(dirname(dest), { recursive: true });
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--allow-file-access-from-files",
      // Gives the Google Fonts stylesheet time to load before the screenshot.
      "--virtual-time-budget=8000",
      `--window-size=${width},${height}`,
      `--screenshot=${raw}`,
      TEMPLATE,
    ],
    { stdio: "ignore" },
  );
  // Play rejects alpha in the feature graphic; flatten and re-encode at the exact size.
  await sharp(raw)
    .resize(width, height, { fit: "cover" })
    .flatten({ background: "#d4dee7" })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(dest);
  rmSync(raw);
  console.log(`wrote ${out} (${width}×${height})`);
}
