/**
 * Backing-store resolution for the game canvas. The game draws in "world units" (see
 * worldView.ts); on HiDPI screens the canvas gets proportionally more real pixels so it
 * stays sharp, and a base transform maps world units onto them. This file holds the pure
 * sizing maths plus the one piece of shared state (the current render scale) that
 * offscreen sprite caches read, so they rasterise at the density the screen needs.
 * Only one Engine is mounted at a time today (the multiplayer backdrop and race canvas
 * never render together, and single-player lives on another route); even if two were,
 * they size to the window and so would agree on the scale.
 */

/** Highest device-pixel ratio we render at; beyond 3x the extra detail isn't visible. */
export const MAX_RENDER_SCALE = 3;

/**
 * Highest density, in device pixels per world unit, that offscreen sprite/label/neon
 * caches rasterise at. On a big desktop the true density is dpr x world scale (e.g.
 * 2.27 x 2 = 4.5); a cached sprite's memory grows with the square of this (about 0.4 MB
 * for a typical 100 x 60 unit sprite at 4x), so capping at 4 keeps a full 160-entry
 * sprite cache within tens of MB. Past 4x the extra detail on small cached art isn't
 * visible. Tower bodies keep their own, lower cap (they are large flat-shaded rectangles).
 */
export const MAX_SPRITE_SCALE = 4;

/** Granularity of the cache-density quantisation, see {@link quantizeRenderScale}. */
export const CACHE_SCALE_STEP = 0.5;

/** Granularity of a budget-limited scale, so dragging a big window doesn't change it every pixel. */
export const BUDGET_SCALE_STEP = 0.25;

/** Backing-pixel ceiling (about a 4K frame) so huge windows don't tank the frame rate. */
export const MAX_BACKING_PIXELS = 8_000_000;

/** The backing-store size for a canvas and the exact scale it maps to. */
export interface BackingSize {
  /** Integer backing-store width in device pixels. */
  width: number;
  /** Integer backing-store height in device pixels. */
  height: number;
  /** Exact horizontal logical-to-device scale (width / cssW, after rounding). */
  scaleX: number;
  /** Exact vertical logical-to-device scale (height / cssH, after rounding). */
  scaleY: number;
  /** The nominal uniform scale chosen before rounding (>= 1); what sprite caches follow. */
  scale: number;
}

/**
 * Picks how many backing pixels to use per CSS pixel: the device pixel ratio, capped
 * at {@link MAX_RENDER_SCALE}, lowered when the frame would exceed the pixel budget,
 * and never below 1 (a huge window renders soft rather than sub-pixel).
 * @param cssW - Canvas width in CSS pixels.
 * @param cssH - Canvas height in CSS pixels.
 * @param devicePixelRatio - `window.devicePixelRatio`; missing, NaN or <= 0 counts as 1.
 * @returns Integer backing dimensions plus the per-axis scale actually in effect.
 * @example
 * computeBackingSize(390, 844, 3); // { width: 1170, height: 2532, scaleX: 3, scaleY: 3, scale: 3 }
 */
export function computeBackingSize(cssW: number, cssH: number, devicePixelRatio?: number): BackingSize {
  const w = Number.isFinite(cssW) && cssW > 0 ? cssW : 0;
  const h = Number.isFinite(cssH) && cssH > 0 ? cssH : 0;
  const dpr = devicePixelRatio !== undefined && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  let scale = Math.min(dpr, MAX_RENDER_SCALE);
  const cssArea = w * h;
  if (cssArea > 0 && cssArea * scale * scale > MAX_BACKING_PIXELS) {
    // Round down to a step so the result still fits the budget
    const fit = Math.sqrt(MAX_BACKING_PIXELS / cssArea);
    scale = Math.min(scale, Math.floor(fit / BUDGET_SCALE_STEP + 1e-9) * BUDGET_SCALE_STEP);
  }
  scale = Math.max(1, scale);
  const width = Math.round(w * scale);
  const height = Math.round(h * scale);
  return {
    width,
    height,
    // Rounding makes the true ratio differ slightly; use it so content fills the store exactly
    scaleX: w > 0 && width > 0 ? width / w : scale,
    scaleY: h > 0 && height > 0 ? height / h : scale,
    scale,
  };
}

let renderScale = 1;

/** The scale the engine currently renders at (1 until an Engine reports one). */
export function getRenderScale(): number {
  return renderScale;
}

/**
 * Rounds a device-pixels-per-world-unit density up to a {@link CACHE_SCALE_STEP}. The world
 * scale changes continuously while a window is dragged, and every distinct render scale
 * invalidates the sprite caches; stepping it bounds the rebuilds to a handful per drag.
 * Rounding up (never down) keeps cached art at least as sharp as needed.
 * @param density - backing scale x world scale; invalid or <= 1 counts as 1.
 * @returns The quantised density, >= 1.
 * @example
 * quantizeRenderScale(2.27); // 2.5
 */
export function quantizeRenderScale(density: number): number {
  if (!Number.isFinite(density) || density <= 1) return 1;
  return Math.max(1, Math.ceil(density / CACHE_SCALE_STEP - 1e-9) * CACHE_SCALE_STEP);
}

/**
 * Records the engine's render scale (device pixels per world unit, quantised by the
 * caller). Module-level because sprite helpers have no handle on the Engine; caches
 * compare their own effective scale against it before reuse.
 * @param scale - Density from {@link quantizeRenderScale}.
 * @returns True if the value actually changed.
 */
export function setRenderScale(scale: number): boolean {
  const next = Number.isFinite(scale) && scale >= 1 ? scale : 1;
  // Ignore float noise; real changes are at least a budget step apart
  if (Math.abs(next - renderScale) < 0.01) return false;
  renderScale = next;
  return true;
}

/**
 * Media query that matches only while the device pixel ratio is `dpr`, so it fires once
 * when the ratio changes (monitor move) and must be re-armed with the new ratio.
 * @example
 * resolutionQuery(2); // "(resolution: 2dppx)"
 */
export function resolutionQuery(dpr: number): string {
  return `(resolution: ${Number.isFinite(dpr) && dpr > 0 ? dpr : 1}dppx)`;
}
