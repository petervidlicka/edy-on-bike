/**
 * Draws the pooled ground dust puffs: flat low-alpha discs, no gradients and no shadow blur,
 * tinted from the biome's ground colour. Runs inside the camera transform in world units, so
 * puffs stay on the ground as the view zooms.
 */
import { DustPuffs } from "../DustPuffs";
import { hexToRgb } from "../environments/colorLerp";

/** How far the ground colour is pulled towards white, so dust reads light on any biome. */
const DUST_LIGHTEN = 0.55;

let cachedGround = "";
let cachedTint = "rgb(220,220,220)";

/** Light dust colour for a ground colour; cached because the ground only changes at biome shifts. */
function dustTint(ground: string): string {
  if (ground !== cachedGround) {
    const [r, g, b] = hexToRgb(ground);
    const mix = (c: number) => Math.round(c + (255 - c) * DUST_LIGHTEN);
    cachedTint = `rgb(${mix(r)},${mix(g)},${mix(b)})`;
    cachedGround = ground;
  }
  return cachedTint;
}

/**
 * Draws every live puff.
 * @param ctx - Canvas context, already in world units under the camera.
 * @param dust - The pool to draw.
 * @param ground - The current biome's ground colour (hex), used to tint the dust.
 */
export function drawDustPuffs(ctx: CanvasRenderingContext2D, dust: DustPuffs, ground: string): void {
  ctx.save();
  ctx.fillStyle = dustTint(ground);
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
