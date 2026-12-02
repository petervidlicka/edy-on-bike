/**
 * Builds the whole app-icon set from the single original artwork,
 * `assets/original/icon-original-512.jpg` (a 512 px JPEG whose corners were pre-rounded to
 * white). Run with `npm run icons:render`; it is deterministic, so the icons can always be
 * regenerated from that one file. After running, `npm run cap:assets` turns the results in
 * `assets/` into the native iOS/Android resources.
 *
 * Steps and why they exist:
 *  1. Decode to raw RGB, then flood-fill the near-white area touching each corner (limited
 *     to that corner's quadrant so white clouds are never touched). Apple wants a full-bleed
 *     square and applies its own corner mask, so the baked-in white corners must go.
 *  2. Grow that mask a few pixels to cover the anti-aliased rim, and paint it with the median
 *     sky colour sampled just inside the corner, so the sky runs to every edge without a seam.
 *  3. Median(3) to calm JPEG speckle on the flat fills, Lanczos-3 upscale to 1024, light
 *     sharpen to keep the outlines crisp. This is the master icon.
 *  4. Derive every other size and layer from the master (Android adaptive layers, splash
 *     tile, web/PWA icons) so they all share one look.
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const at = (...p) => join(root, ...p);
const SOURCE = at("assets", "original", "icon-original-512.jpg");
const SPLASH_BG = "#18181b"; // matches capacitor.config.ts and the cap:assets script
const MASTER = 1024;

if (!existsSync(SOURCE)) {
  console.error(`Missing source artwork: ${SOURCE}`);
  process.exit(1);
}

/** Per-channel median of a small square patch, so JPEG noise cannot pick the fill colour. */
function patchMedian(data, w, cx, cy, half) {
  const ch = [[], [], []];
  for (let y = cy - half; y <= cy + half; y++) {
    for (let x = cx - half; x <= cx + half; x++) {
      const i = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) ch[c].push(data[i + c]);
    }
  }
  return ch.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
}

/** Replaces the baked-in white rounded corners of the raw RGB buffer with sky colour. */
function fillCorners(data, w, h) {
  const isWhite = (i) => data[i] > 232 && data[i + 1] > 232 && data[i + 2] > 232;
  const mask = new Uint8Array(w * h);
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];
  const fills = [
    patchMedian(data, w, 60, 60, 6),
    patchMedian(data, w, w - 61, 60, 6),
    patchMedian(data, w, 60, h - 61, 6),
    patchMedian(data, w, w - 61, h - 61, 6),
  ];
  corners.forEach(([sx, sy], ci) => {
    const stack = [[sx, sy]];
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const p = y * w + x;
      if (mask[p] || !isWhite(p * 3)) continue;
      if (Math.abs(x - sx) > 140 || Math.abs(y - sy) > 140) continue;
      mask[p] = ci + 1;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  });
  // The rim between the white corner and the sky is JPEG-speckled (values 217-238, mostly under
  // the white threshold) and its tail runs ~30 px along the edge. Only flat sky lies this close to
  // the corners of this image (the nearest cloud is ~70 px away), so grow generously.
  const GROW = 14;
  const grown = new Uint8Array(mask);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const m = mask[y * w + x];
      if (!m) continue;
      for (let dy = -GROW; dy <= GROW; dy++) {
        for (let dx = -GROW; dx <= GROW; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || dx * dx + dy * dy > GROW * GROW) continue;
          if (!grown[ny * w + nx]) grown[ny * w + nx] = m;
        }
      }
    }
  }
  for (let p = 0; p < w * h; p++) {
    const m = grown[p];
    if (!m) continue;
    data.set(fills[m - 1], p * 3);
  }
  // One flat sky colour for the adaptive background layer: the per-channel median of the whole
  // artwork. Sky covers most of it, so this is the sky's own colour; matching it (rather than a
  // corner sample, which sits 1-2 levels off) keeps the foreground's feathered edge invisible.
  const sky = [0, 1, 2].map((c) => {
    const vals = [];
    for (let p = 0; p < w * h; p += 3) vals.push(data[p * 3 + c]);
    return vals.sort((a, b) => a - b)[vals.length >> 1];
  });
  return sky;
}

/**
 * Bounding box of the rider and bike (dark outlines and saturated red/blue), ignoring clouds
 * and the road shadow, which are light and low-chroma.
 */
function subjectBox(data, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (lum < 140 || chroma > 90) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const png = (img) => img.png({ compressionLevel: 9 });
const save = async (img, ...path) => {
  const file = at(...path);
  mkdirSync(dirname(file), { recursive: true });
  await png(img).toFile(file);
  console.log(`wrote ${file}`);
};

const src = await sharp(SOURCE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: w, height: h } = src.info;
const sky = fillCorners(src.data, w, h);
const skyHex = `#${sky.map((c) => c.toString(16).padStart(2, "0")).join("")}`;

const masterBuf = await sharp(src.data, { raw: { width: w, height: h, channels: 3 } })
  .median(3)
  .resize(MASTER, MASTER, { kernel: "lanczos3" })
  .sharpen({ sigma: 1.2 })
  .removeAlpha()
  .png()
  .toBuffer();
const master = () => sharp(masterBuf);

// iOS app icon source, and the web/PWA icons
await save(master(), "assets", "icon-only.png");
for (const [size, ...path] of [
  [512, "public", "icon-512x512.png"],
  [192, "public", "icon-192x192.png"],
  [512, "app", "icon.png"],
  [180, "app", "apple-icon.png"],
]) {
  await save(master().resize(size, size, { kernel: "lanczos3" }), ...path);
}

// Android adaptive background: the flat sky colour
await save(
  sharp({ create: { width: MASTER, height: MASTER, channels: 3, background: skyHex } }),
  "assets",
  "icon-background.png",
);

// assets/icon-foreground.png / icon-background.png: inputs the Capacitor tool insists on. Our own
// android-adaptive.mjs overwrites the Android adaptive layers it generates from them, so these
// two files are only a standalone preview (rider inside the central 66%, edges feathered).
{
  const raw = await master().raw().toBuffer({ resolveWithObject: true });
  const box = subjectBox(raw.data, MASTER, MASTER);
  const k = Math.min((MASTER * 0.66) / box.w, (MASTER * 0.66) / box.h);
  if (!(k > 0 && k <= 1)) {
    throw new Error(`Foreground scale ${k.toFixed(2)} is outside (0, 1]: the subject box detection does not fit this artwork`);
  }
  const size = Math.round(MASTER * k);
  const cx = (box.x0 + box.w / 2) * k;
  const cy = (box.y0 + box.h / 2) * k;
  const feather = Math.round(size * 0.02); // narrow, so the cloud near the left edge is not faded
  const maskSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="${feather * 1.5}" y="${feather * 1.5}" width="${size - feather * 3}" height="${size - feather * 3}" fill="#fff"/></svg>`,
  );
  const alpha = await sharp(maskSvg).blur(feather / 2).extractChannel(3).raw().toBuffer();
  // Resize in its own pass: sharp applies joinChannel before resize within one pipeline
  const small = await master().resize(size, size, { kernel: "lanczos3" }).removeAlpha().png().toBuffer();
  const art = await sharp(small)
    .joinChannel(alpha, { raw: { width: size, height: size, channels: 1 } })
    .png()
    .toBuffer();
  const left = Math.round(MASTER / 2 - cx);
  const top = Math.round(MASTER / 2 - cy);
  await save(
    sharp({ create: { width: MASTER, height: MASTER, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: art, left, top }]),
    "assets",
    "icon-foreground.png",
  );
}

// Splash (light and dark are the same: the app's splash colour with the icon as a rounded tile)
{
  const S = 2732;
  const tile = Math.round(S * 0.28);
  const radius = Math.round(tile * 0.22);
  const roundMask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tile}" height="${tile}"><rect width="${tile}" height="${tile}" rx="${radius}" fill="#fff"/></svg>`,
  );
  // Use the rounded rect's own alpha as the tile's alpha channel (corners stay transparent)
  const tileRgba = await master()
    .resize(tile, tile, { kernel: "lanczos3" })
    .ensureAlpha()
    .png()
    .toBuffer();
  const tileImg = await sharp(tileRgba)
    .composite([{ input: roundMask, blend: "dest-in" }])
    .png()
    .toBuffer();
  // compositing re-adds an alpha channel; drop it in a second pass so the splash is opaque
  const composed = await sharp({ create: { width: S, height: S, channels: 3, background: SPLASH_BG } })
    .composite([{ input: tileImg, left: Math.round((S - tile) / 2), top: Math.round((S - tile) / 2) }])
    .png()
    .toBuffer();
  await save(sharp(composed).removeAlpha(), "assets", "splash.png");
  await save(sharp(composed).removeAlpha(), "assets", "splash-dark.png");
}

console.log(`sky colour ${skyHex}`);
