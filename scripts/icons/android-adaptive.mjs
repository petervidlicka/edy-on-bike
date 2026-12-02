/**
 * Writes the Android adaptive-icon layers ourselves, after `@capacitor/assets` has run.
 * Run by `npm run cap:assets` (see scripts/icons/README.md).
 *
 * Why: @capacitor/assets 3.0.5 emits the foreground/background at the legacy launcher size
 * (192 px at xxxhdpi) and wraps both in a 16.7% `<inset>`, so every Android 8+ device
 * stretches a 192 px layer to 288 px, which looks soft. Here each foreground is rendered
 * straight from the 1024 px master at the real 108 dp layer size and the XML has no inset.
 *
 * Layout: a layer is 108 dp; the launcher shows the central 72 dp (66 dp safe circle).
 * The artwork is therefore drawn at 72/108 of the layer, centred, with its sky feathered to
 * transparent before the art's edge so it melts into the flat `ic_launcher_background` colour.
 */
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const res = join(root, "android", "app", "src", "main", "res");
const MASTER = join(root, "assets", "icon-only.png");

/** 108 dp adaptive layer size in pixels per density bucket. */
const LAYER_PX = { ldpi: 81, mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
const VISIBLE = 72 / 108;

if (!existsSync(res)) {
  console.error(`Android resources not found at ${res}`);
  process.exit(1);
}

// Flat sky colour, sampled by prepare-original.mjs into the background asset
const bg = await sharp(join(root, "assets", "icon-background.png")).raw().toBuffer();
const skyHex = `#${[bg[0], bg[1], bg[2]].map((c) => c.toString(16).padStart(2, "0")).join("")}`;

for (const [density, layer] of Object.entries(LAYER_PX)) {
  const art = Math.round(layer * VISIBLE);
  const feather = Math.max(2, Math.round(art * 0.02));
  const maskSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${art}" height="${art}"><rect x="${feather * 1.5}" y="${feather * 1.5}" width="${art - feather * 3}" height="${art - feather * 3}" fill="#fff"/></svg>`,
  );
  const alpha = await sharp(maskSvg).blur(Math.max(0.3, feather / 2)).extractChannel(3).raw().toBuffer();
  // Resize in its own pass: sharp applies joinChannel before resize within one pipeline
  const small = await sharp(MASTER).resize(art, art, { kernel: "lanczos3" }).removeAlpha().png().toBuffer();
  const feathered = await sharp(small)
    .joinChannel(alpha, { raw: { width: art, height: art, channels: 1 } })
    .png()
    .toBuffer();
  const dir = join(res, `mipmap-${density}`);
  mkdirSync(dir, { recursive: true });
  const offset = Math.round((layer - art) / 2);
  await sharp({ create: { width: layer, height: layer, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: feathered, left: offset, top: offset }])
    .png({ compressionLevel: 9 })
    .toFile(join(dir, "ic_launcher_foreground.png"));
  // The flat colour replaces the tool's per-density background bitmaps
  const stale = join(dir, "ic_launcher_background.png");
  if (existsSync(stale)) unlinkSync(stale);
  console.log(`wrote ${density} foreground ${layer}x${layer}`);
}

const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
mkdirSync(join(res, "mipmap-anydpi-v26"), { recursive: true });
writeFileSync(join(res, "mipmap-anydpi-v26", "ic_launcher.xml"), adaptive);
writeFileSync(join(res, "mipmap-anydpi-v26", "ic_launcher_round.xml"), adaptive);
writeFileSync(
  join(res, "values", "ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${skyHex}</color>
</resources>
`,
);
console.log(`adaptive XML written, background ${skyHex}`);
