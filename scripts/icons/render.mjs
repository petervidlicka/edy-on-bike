/**
 * Renders the app-icon candidates (and stage-2 derivatives) into scripts/icons/out/.
 * It bundles entry.ts (which imports the real game renderer) with esbuild, loads it in
 * headless Chrome once per image, and reads the canvas PNG back from the page DOM.
 * Run: `npm run icons:render` (optionally `-- --only=a,c --derivatives=a`).
 * Override the browser with CHROME_PATH. See README.md.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
// sharp ships with Next.js (image optimisation), so it is already in node_modules.
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const outDir = join(here, "out");

const CANDIDATES = { a: "a-game-true-day", b: "b-bold-simple", c: "c-night-tokyo" };

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a) => a.replace(/^--/, "").split("="))
    .map(([k, v]) => [k, v ?? "true"]),
);
const only = (args.only ?? "a,b,c").split(",");
const derivativesFor = args.derivatives ?? "b";

const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!existsSync(chrome)) {
  console.error(`Chrome not found at "${chrome}". Install Google Chrome or set CHROME_PATH to its executable.`);
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), "edy-icons-"));
try {
  await build({
    entryPoints: [join(here, "entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    outfile: join(work, "bundle.js"),
    tsconfig: join(root, "tsconfig.json"),
    logLevel: "warning",
  });
  writeFileSync(
    join(work, "page.html"),
    '<!doctype html><meta charset="utf-8"><body style="margin:0"><script src="bundle.js"></script>',
  );

  /** Loads the page for one render job and writes the resulting PNG to `file`. */
  const render = async (hash, file) => {
    const res = spawnSync(
      chrome,
      [
        "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
        `--user-data-dir=${join(work, "profile")}`, "--virtual-time-budget=3000", "--dump-dom",
        `${pathToFileURL(join(work, "page.html")).href}#${hash}`,
      ],
      { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
    );
    const m = /<pre id="out">data:image\/png;base64,([A-Za-z0-9+/=]+)<\/pre>/.exec(res.stdout ?? "");
    if (!m) {
      console.error(`Render failed for ${hash}\n${res.stderr ?? ""}`);
      process.exit(1);
    }
    mkdirSync(dirname(file), { recursive: true });
    let png = Buffer.from(m[1], "base64");
    // Canvas PNGs always carry an alpha channel; App Store icons must be opaque, so drop it
    // for every layer except the Android foreground.
    if (!hash.includes("layer=foreground")) png = await sharp(png).removeAlpha().png().toBuffer();
    writeFileSync(file, png);
    console.log(`wrote ${file}`);
  };

  for (const v of only) {
    const dir = join(outDir, CANDIDATES[v]);
    await render(`variant=${v}&layer=full&size=1024`, join(dir, "icon-1024.png"));
    await render(`variant=${v}&layer=sheet`, join(dir, "contact-sheet.png"));
  }
  if (CANDIDATES[derivativesFor]) {
    const dir = join(outDir, CANDIDATES[derivativesFor]);
    await render(`variant=${derivativesFor}&layer=foreground&size=1024`, join(dir, "foreground-1024.png"));
    await render(`variant=${derivativesFor}&layer=background&size=1024`, join(dir, "background-1024.png"));
    await render(`variant=${derivativesFor}&layer=splash&size=2732`, join(dir, "splash-2732.png"));
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
