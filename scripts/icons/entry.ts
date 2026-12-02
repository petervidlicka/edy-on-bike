/**
 * Browser entry for the icon renderer. It imports the real game drawing code (rider, bike,
 * Tokyo night sky, biome palettes) and composes each icon candidate on a canvas. The Node
 * driver (render.mjs) bundles this file, loads it in headless Chrome with a URL hash such
 * as `#variant=a&layer=full&size=1024` and reads the finished PNG back from the page.
 */
import { drawPlayer } from "@/game/rendering/PlayerRenderer";
import { drawTokyoNightSky } from "@/game/rendering/background/tokyoBackground";
import { setSceneTimeMs } from "@/game/rendering/sceneClock";
import { SUBURBAN_PALETTE } from "@/game/environments/suburban";
import { TOKYO_PALETTE } from "@/game/environments/tokyo";
import { getSkinById } from "@/game/skins";
import { TrickType, type PlayerState } from "@/game/types";
import type { RiderGear } from "@/game/environments/types";

type Variant = "a" | "b" | "c";
type Layer = "full" | "foreground" | "background" | "splash" | "sheet";

/** The game draws the rider for a ~64x58 box; this is how many canvas pixels one game unit gets offscreen. */
const RIDER_UNIT = 16;
const SPLASH_BG = "#18181b";

interface RiderLook {
  /** Multiplier applied to every stroke width the game code sets, so thin lines read boldly. */
  strokeBoost: number;
  /** Outline thickness in game units (a sticker-style silhouette pass). */
  outline: number;
  outlineColor: string;
  gear?: RiderGear;
  /** Wheelie pose. */
  tilt: number;
  lean: number;
}

interface RiderSprite {
  canvas: HTMLCanvasElement;
  /** Tight alpha bounding box inside `canvas`. */
  box: { x: number; y: number; w: number; h: number };
}

/**
 * Wraps a 2D context so every `lineWidth` assignment is multiplied. Lets us thicken the
 * game's strokes for icon use without touching or copying the game renderer.
 */
function thickened(ctx: CanvasRenderingContext2D, boost: number): CanvasRenderingContext2D {
  return new Proxy(ctx, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
    set(target, prop, value) {
      if (prop === "lineWidth" && typeof value === "number") target.lineWidth = value * boost;
      else Reflect.set(target, prop, value, target);
      return true;
    },
  });
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function get2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  return ctx;
}

function alphaBox(c: HTMLCanvasElement): RiderSprite["box"] {
  const { data } = get2d(c).getImageData(0, 0, c.width, c.height);
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (data[(y * c.width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Draws Edy Classic in a wheelie with the game's own renderer, plus a thick silhouette outline. */
function buildRider(look: RiderLook): RiderSprite {
  const size = 150 * RIDER_UNIT;
  const raw = makeCanvas(size, size);
  const rctx = get2d(raw);
  rctx.scale(RIDER_UNIT, RIDER_UNIT);
  rctx.lineCap = "round";
  rctx.lineJoin = "round";
  const player: PlayerState = {
    x: 40, y: 40, width: 50, height: 55, velocityY: 0, jumpCount: 0, isOnGround: false,
    wheelRotation: 0.6, bikeTilt: look.tilt, riderLean: look.lean, riderCrouch: 0.1, legTuck: 0,
    ridingObstacle: null, backflipAngle: 0, isBackflipping: false, flipDirection: 1,
    activeTrick: TrickType.NONE, trickProgress: 0, trickPhase: "extend", trickCompletions: 0,
    rampBoost: null, rampSurfaceAngle: 0, targetFlipCount: 0, targetTrickCount: 0,
  };
  drawPlayer(thickened(rctx, look.strokeBoost), player, getSkinById("default"), look.gear);

  // Outline pass: stamp a tinted copy of the silhouette around the figure, then the figure on top.
  const tint = makeCanvas(size, size);
  const tctx = get2d(tint);
  tctx.drawImage(raw, 0, 0);
  tctx.globalCompositeOperation = "source-in";
  tctx.fillStyle = look.outlineColor;
  tctx.fillRect(0, 0, size, size);

  const out = makeCanvas(size, size);
  const octx = get2d(out);
  const r = look.outline * RIDER_UNIT;
  for (let ring = 1; ring <= 3; ring++) {
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      octx.drawImage(tint, Math.cos(a) * r * (ring / 3), Math.sin(a) * r * (ring / 3));
    }
  }
  octx.drawImage(raw, 0, 0);
  return { canvas: out, box: alphaBox(out) };
}

/** Draws the sprite so its (rotated) bounding box is `targetW` wide, centred at (cx, cy). */
function placeRider(ctx: CanvasRenderingContext2D, s: RiderSprite, cx: number, cy: number, targetW: number, rot: number) {
  const rotW = s.box.w * Math.abs(Math.cos(rot)) + s.box.h * Math.abs(Math.sin(rot));
  const k = targetW / rotW;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(k, k);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(s.canvas, -(s.box.x + s.box.w / 2), -(s.box.y + s.box.h / 2));
  ctx.restore();
}

/** Rendered height of the sprite when its width is `w` (unrotated). */
function heightFor(s: RiderSprite, w: number): number {
  return (s.box.h / s.box.w) * w;
}

function vGradient(ctx: CanvasRenderingContext2D, S: number, top: string, bottom: string, to = S) {
  const g = ctx.createLinearGradient(0, 0, 0, to);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
}

/** The game's three-ellipse cloud shape (see background/shared.ts), reproduced at icon scale. */
function cloud(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  for (const [ex, ey, rx, ry] of [[0.3, 0.5, 0.3, 0.5], [0.6, 0.35, 0.25, 0.45], [0.45, 0.3, 0.2, 0.35], [0.16, 0.7, 0.16, 0.3], [0.78, 0.68, 0.18, 0.3]]) {
    ctx.beginPath();
    ctx.ellipse(x + w * ex, y + h * ey, w * rx, h * ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundedLine(ctx: CanvasRenderingContext2D, x0: number, y: number, x1: number, width: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
}

function drawSky(ctx: CanvasRenderingContext2D, S: number, v: Variant) {
  if (v === "a") {
    // Game suburban sky, nudged to read bluer than the in-game grey so it does not look flat
    vGradient(ctx, S, "#9fc0dc", SUBURBAN_PALETTE.skyBottom, S * 0.86);
    cloud(ctx, S * 0.06, S * 0.13, S * 0.34, S * 0.12, "rgba(255,255,255,0.95)");
    cloud(ctx, S * 0.64, S * 0.1, S * 0.3, S * 0.1, "rgba(255,255,255,0.95)");
    cloud(ctx, S * 0.7, S * 0.3, S * 0.2, S * 0.07, "rgba(255,255,255,0.8)");
  } else if (v === "b") {
    vGradient(ctx, S, "#0a84ff", "#5ac8fa");
    cloud(ctx, S * 0.54, S * 0.1, S * 0.36, S * 0.13, "rgba(255,255,255,0.96)");
  } else {
    // Tokyo night: the game's own indigo sky with its stars, moon and Fuji/skyline layer
    const logical = 400;
    const k = S / logical;
    vGradient(ctx, S, TOKYO_PALETTE.sky, TOKYO_PALETTE.skyBottom, S * 0.86);
    ctx.save();
    ctx.scale(k, k);
    setSceneTimeMs(1500);
    drawTokyoNightSky(ctx, { left: 0, right: logical, top: 0, bottom: logical }, logical * 0.86, 0);
    ctx.restore();
  }
}

function drawGround(ctx: CanvasRenderingContext2D, S: number, v: Variant, roadTop: number) {
  const pal = v === "c" ? TOKYO_PALETTE : SUBURBAN_PALETTE;
  ctx.fillStyle = pal.ground;
  ctx.fillRect(0, roadTop - S * 0.03, S, S);
  ctx.fillStyle = pal.road;
  ctx.fillRect(0, roadTop, S, S);
  ctx.setLineDash([S * 0.05, S * 0.04]);
  roundedLine(ctx, 0, roadTop + (S - roadTop) * 0.5, S, S * 0.008, pal.roadLine);
  ctx.setLineDash([]);
}

/** Renders one icon layer at `S` x `S` pixels. */
function renderIcon(v: Variant, layer: Layer, S: number): HTMLCanvasElement {
  const canvas = makeCanvas(S, S);
  const ctx = get2d(canvas);
  const withBg = layer === "full" || layer === "background";

  if (layer === "splash") {
    ctx.fillStyle = SPLASH_BG;
    ctx.fillRect(0, 0, S, S);
  }
  if (withBg) drawSky(ctx, S, v);
  if (layer === "background") return canvas;

  const night = v === "c";
  const look: RiderLook =
    v === "b"
      ? { strokeBoost: 1.7, outline: 1.6, outlineColor: "#0b2a4a", tilt: 0.5, lean: 0.35 }
      : night
        ? { strokeBoost: 1.5, outline: 1.2, outlineColor: "#ffffff", gear: "hachimaki", tilt: 0.5, lean: 0.35 }
        : { strokeBoost: 1.5, outline: 1.4, outlineColor: "#1d2b44", tilt: 0.5, lean: 0.35 };
  const rider = buildRider(look);

  if (layer === "splash") {
    const solid = buildRider({ ...look, outlineColor: "#ffffff", outline: 1.2 });
    placeRider(ctx, solid, S / 2, S / 2, S * 0.25, 0);
    return canvas;
  }
  if (layer === "foreground") {
    placeRider(ctx, rider, S / 2, S / 2, S * 0.62, v === "b" ? -0.12 : 0);
    return canvas;
  }

  if (v === "a") {
    const roadTop = S * 0.84;
    drawGround(ctx, S, v, roadTop);
    const w = S * 0.74;
    const h = heightFor(rider, w);
    // Soft shadow under the rear wheel, then the rider standing on the road line
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.beginPath();
    ctx.ellipse(S * 0.36, roadTop + S * 0.03, S * 0.17, S * 0.016, 0, 0, Math.PI * 2);
    ctx.fill();
    placeRider(ctx, rider, S * 0.5, roadTop + S * 0.005 - h / 2, w, 0);
  } else if (v === "b") {
    const w = S * 0.8;
    roundedLine(ctx, S * 0.1, S * 0.5, S * 0.28, S * 0.022, "rgba(255,255,255,0.85)");
    roundedLine(ctx, S * 0.1, S * 0.63, S * 0.26, S * 0.022, "rgba(255,255,255,0.7)");
    roundedLine(ctx, S * 0.1, S * 0.76, S * 0.22, S * 0.022, "rgba(255,255,255,0.55)");
    placeRider(ctx, rider, S * 0.5, S * 0.55, w, -0.12);
  } else {
    const roadTop = S * 0.84;
    // Neon halo behind the rider
    const halo = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.05, S * 0.5, S * 0.5, S * 0.5);
    halo.addColorStop(0, "rgba(255,46,147,0.55)");
    halo.addColorStop(0.55, "rgba(120,60,255,0.22)");
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, S, S);
    drawGround(ctx, S, v, roadTop);
    // Neon reflection streak on the wet road
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, roadTop, S, S - roadTop);
    ctx.clip();
    ctx.translate(S * 0.5, roadTop);
    ctx.scale(1, 0.32);
    const refl = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.42);
    refl.addColorStop(0, "rgba(255,46,147,0.6)");
    refl.addColorStop(1, "rgba(255,46,147,0)");
    ctx.fillStyle = refl;
    ctx.fillRect(-S * 0.5, 0, S, S);
    ctx.restore();
    const w = S * 0.74;
    const cy = roadTop + S * 0.005 - heightFor(rider, w) / 2;
    ctx.save();
    ctx.shadowColor = "#00e5ff";
    ctx.shadowBlur = S * 0.05;
    placeRider(ctx, rider, S * 0.5, cy, w, 0);
    ctx.restore();
    placeRider(ctx, rider, S * 0.5, cy, w, 0);
  }
  return canvas;
}

/** Halves the image repeatedly before the final draw so small sizes are filtered, not aliased. */
function downscale(src: HTMLCanvasElement, size: number): HTMLCanvasElement {
  let cur = src;
  while (cur.width / 2 >= size) {
    const next = makeCanvas(cur.width / 2, cur.height / 2);
    const c = get2d(next);
    c.imageSmoothingQuality = "high";
    c.drawImage(cur, 0, 0, next.width, next.height);
    cur = next;
  }
  const out = makeCanvas(size, size);
  const c = get2d(out);
  c.imageSmoothingQuality = "high";
  c.drawImage(cur, 0, 0, size, size);
  return out;
}

/** Contact sheet: the icon at 1024/180/120/60/32 px with an iOS-style mask, preview only. */
function renderSheet(v: Variant): HTMLCanvasElement {
  const master = renderIcon(v, "full", 1024);
  const sizes = [1024, 180, 120, 60, 32];
  const gap = 48;
  const W = sizes.reduce((a, b) => a + b, 0) + gap * (sizes.length + 1);
  const H = 1024 + gap * 2;
  const sheet = makeCanvas(W, H);
  const ctx = get2d(sheet);
  ctx.fillStyle = "#d9d9dd";
  ctx.fillRect(0, 0, W, H);
  let x = gap;
  for (const s of sizes) {
    const img = s === 1024 ? master : downscale(master, s);
    const y = (H - s) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, s, s, s * 0.2237);
    ctx.clip();
    ctx.drawImage(img, x, y);
    ctx.restore();
    x += s + gap;
  }
  return sheet;
}

function main() {
  const params = new URLSearchParams(location.hash.slice(1));
  const v = (params.get("variant") ?? "a") as Variant;
  const layer = (params.get("layer") ?? "full") as Layer;
  const size = Number(params.get("size") ?? 1024);
  const canvas = layer === "sheet" ? renderSheet(v) : renderIcon(v, layer, size);
  const out = document.createElement("pre");
  out.id = "out";
  out.textContent = canvas.toDataURL("image/png");
  document.body.appendChild(out);
}

main();
