/**
 * Backing-store resolution for the game canvas. The game draws in CSS-pixel "logical"
 * units; on HiDPI screens the canvas gets proportionally more real pixels so it stays
 * sharp, and a base transform maps logical units onto them. This file holds the pure
 * sizing maths plus the one piece of shared state (the current render scale) that
 * offscreen sprite caches read, so they rasterise at the density the screen needs.
 */

/** Highest device-pixel ratio we render at; beyond 3x the extra detail isn't visible. */
export const MAX_RENDER_SCALE = 3;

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
    scale = Math.sqrt(MAX_BACKING_PIXELS / cssArea);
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
const listeners = new Set<() => void>();

/** The scale the engine currently renders at (1 until an Engine reports one). */
export function getRenderScale(): number {
  return renderScale;
}

/**
 * Records the engine's render scale and tells caches to drop anything rasterised at the
 * old one. This is module-level because sprite helpers have no handle on the Engine;
 * it is safe because only one Engine is ever mounted at a time (see useGameEngine).
 * @param scale - Nominal uniform scale from {@link computeBackingSize}.
 */
export function setRenderScale(scale: number): void {
  const next = Number.isFinite(scale) && scale >= 1 ? scale : 1;
  // Compare at 1/100 so sub-pixel jitter in the budget scale doesn't thrash the caches
  if (Math.round(next * 100) === Math.round(renderScale * 100)) return;
  renderScale = next;
  for (const listener of listeners) listener();
}

/**
 * Registers a callback fired when the render scale changes, for caches to clear themselves.
 * @returns An unsubscribe function.
 */
export function onRenderScaleChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
