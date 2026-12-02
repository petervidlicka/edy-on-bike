/**
 * Draws the pooled ground dust puffs: flat low-alpha discs, no gradients and no shadow blur,
 * tinted against the biome's road colour. Runs inside the camera transform in world units, so
 * puffs stay on the ground as the view zooms.
 */
import { DustPuffs } from "../DustPuffs";
import { hexToRgb } from "../environments/colorLerp";

/** How far a dark or mid road is pulled towards white. */
const DUST_LIGHTEN = 0.55;
/** Roads brighter than this (0-255 luma) get dark dust instead, since white would vanish on them. */
const LIGHT_ROAD_LUMA = 170;
/** Cool grey a light road is pulled towards, and how far. */
const DUST_SHADE: readonly [number, number, number] = [0xa9, 0xb8, 0xc8];
const DUST_DARKEN = 0.8;

/** Perceived brightness (0-255) of an RGB colour. */
export function lumaOf(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Picks the dust colour for the road the puffs sit on: lighter than a dark or mid road,
 * a cool grey on a light (snow) road, so the puff always reads against it.
 * @param road - Road colour as hex.
 * @returns The dust colour as [r, g, b].
 */
export function dustColorForRoad(road: string): [number, number, number] {
  const [r, g, b] = hexToRgb(road);
  if (lumaOf(r, g, b) > LIGHT_ROAD_LUMA) {
    const toShade = (c: number, target: number) => Math.round(c + (target - c) * DUST_DARKEN);
    return [toShade(r, DUST_SHADE[0]), toShade(g, DUST_SHADE[1]), toShade(b, DUST_SHADE[2])];
  }
  const lighten = (c: number) => Math.round(c + (255 - c) * DUST_LIGHTEN);
  return [lighten(r), lighten(g), lighten(b)];
}

let cachedRoad = "";
let cachedTint = "rgb(220,220,220)";

/** CSS colour for a road colour; cached because the road only changes at biome shifts. */
function dustTint(road: string): string {
  if (road !== cachedRoad) {
    const [r, g, b] = dustColorForRoad(road);
    cachedTint = `rgb(${r},${g},${b})`;
    cachedRoad = road;
  }
  return cachedTint;
}

/**
 * Draws every live puff.
 * @param ctx - Canvas context, already in world units under the camera.
 * @param dust - The pool to draw.
 * @param road - The current biome's road colour (hex), which the puffs sit on and are tinted against.
 */
export function drawDustPuffs(ctx: CanvasRenderingContext2D, dust: DustPuffs, road: string): void {
  ctx.save();
  ctx.fillStyle = dustTint(road);
  for (const p of dust.puffs) {
    if (!p.active) continue;
    const a = DustPuffs.alphaOf(p);
    if (a <= 0.005) continue;
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(p.x, p.y, DustPuffs.radiusOf(p), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
