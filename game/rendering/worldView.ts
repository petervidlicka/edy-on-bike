/**
 * Virtual viewport: maps the real window (CSS px) onto a device-independent "world"
 * the game is laid out in. The game was tuned on an iPhone in landscape, so that view
 * (844 x 390 world units) is the reference every screen shows at minimum. Fixing it
 * means a 1920-px desktop sees the same distance ahead of the rider as a phone does
 * (so reaction time is equal, and multiplayer between the two is fair) and sprites are
 * the same share of the screen everywhere. Pure maths only; the Engine owns the canvas.
 */

import { MAX_WORLD_WIDTH, REFERENCE_HEIGHT, REFERENCE_WIDTH } from "../worldReference";

/** Colour of the pillarbox bars; the app's page background so the bars read as empty page. */
export const PILLARBOX_COLOR = "#18181b";

/** How a CSS-px window maps onto the world. */
export interface WorldView {
  /** World width in world units; exactly {@link REFERENCE_WIDTH} unless the screen is wider than the reference aspect. May be fractional. */
  worldW: number;
  /** World height in world units; exactly {@link REFERENCE_HEIGHT} unless the screen is narrower than the reference aspect. May be fractional. */
  worldH: number;
  /** CSS px per world unit (1 on an 844 x 390 window). */
  scale: number;
  /** CSS-px offset of the drawn area from the left of the window; non-zero only when pillarboxed. */
  offsetX: number;
  /** CSS-px offset of the drawn area from the top of the window; always 0 today (height always fills). */
  offsetY: number;
  /** CSS-px width of the drawn area (the window width minus both pillarbox bars). */
  viewW: number;
  /** CSS-px height of the drawn area. */
  viewH: number;
}

/**
 * Computes the world layout for a window. The limiting axis against the reference
 * decides the scale, so the screen always shows at least the reference view:
 * narrower-than-reference aspects keep world width at exactly 844 and gain height;
 * wider ones keep height at exactly 390 and gain width, up to {@link MAX_WORLD_WIDTH}.
 *
 * Rounding: world sizes are left fractional (the axis that matches the reference is
 * assigned the exact constant, never `css / (css / ref)`, so 844 x 390 is exactly
 * identity). Callers floor derived positions such as the ground line themselves.
 * Zero, negative or non-finite sizes yield the reference world at scale 0 (nothing is
 * visible, but nothing is NaN either).
 * @param cssW - Window width in CSS px.
 * @param cssH - Window height in CSS px.
 * @returns The world size, scale and drawn-area rectangle.
 * @example
 * computeWorldView(844, 390); // { worldW: 844, worldH: 390, scale: 1, offsetX: 0, ... }
 * computeWorldView(1920, 1080); // worldW 844, worldH 474.75, scale 2.2749...
 */
export function computeWorldView(cssW: number, cssH: number): WorldView {
  const w = Number.isFinite(cssW) && cssW > 0 ? cssW : 0;
  const h = Number.isFinite(cssH) && cssH > 0 ? cssH : 0;
  if (w === 0 || h === 0) {
    return { worldW: REFERENCE_WIDTH, worldH: REFERENCE_HEIGHT, scale: 0, offsetX: 0, offsetY: 0, viewW: 0, viewH: 0 };
  }

  // Width-limited (reference aspect or narrower): world width is fixed, height grows
  if (w / REFERENCE_WIDTH <= h / REFERENCE_HEIGHT) {
    const scale = w / REFERENCE_WIDTH;
    return { worldW: REFERENCE_WIDTH, worldH: h / scale, scale, offsetX: 0, offsetY: 0, viewW: w, viewH: h };
  }

  // Height-limited (wider than the reference): world height is fixed, width grows up to the cap
  const scale = h / REFERENCE_HEIGHT;
  const uncapped = w / scale;
  if (uncapped <= MAX_WORLD_WIDTH) {
    return { worldW: uncapped, worldH: REFERENCE_HEIGHT, scale, offsetX: 0, offsetY: 0, viewW: w, viewH: h };
  }
  const viewW = MAX_WORLD_WIDTH * scale;
  return { worldW: MAX_WORLD_WIDTH, worldH: REFERENCE_HEIGHT, scale, offsetX: (w - viewW) / 2, offsetY: 0, viewW, viewH: h };
}

/** Per-frame base transform of the scene, in backing-store (device) pixels. */
export interface BaseTransform {
  /** Horizontal world-unit to device-pixel scale. */
  scaleX: number;
  /** Vertical world-unit to device-pixel scale. */
  scaleY: number;
  /** Device-pixel x of world x = 0 (the left bar's width). */
  offsetX: number;
  /** Device-pixel width of each pillarbox bar to clip out; 0 when there is nothing to clip. */
  barPx: number;
  /**
   * True when the window is wider than the max world aspect. The Engine then paints the whole
   * backing store {@link PILLARBOX_COLOR} before the scene, even if `barPx` rounded to 0: any
   * sub-pixel sliver the scene does not cover is then the same colour as the bars and the page
   * background (`#18181b`), never transparent.
   */
  pillarboxed: boolean;
}

/**
 * Combines the HiDPI backing scale with the world scale and snaps the pillarbox bars to whole
 * device pixels (crisp edges and clip). Kept pure so the Engine's frame setup is testable.
 * @param view - From {@link computeWorldView}.
 * @param backingScaleX - Device px per CSS px, horizontally (from `computeBackingSize`).
 * @param backingScaleY - Device px per CSS px, vertically.
 * @param backingWidth - Backing-store width in device px; a bar is never more than half of it.
 * @returns The scene transform and bar width.
 * @example
 * computeBaseTransform(computeWorldView(844, 390), 2, 2, 1688); // { scaleX: 2, scaleY: 2, offsetX: 0, barPx: 0, pillarboxed: false }
 */
export function computeBaseTransform(view: WorldView, backingScaleX: number, backingScaleY: number, backingWidth: number): BaseTransform {
  const pillarboxed = view.offsetX > 0;
  const barPx = pillarboxed ? Math.min(Math.floor(backingWidth / 2), Math.round(view.offsetX * backingScaleX)) : 0;
  return { scaleX: backingScaleX * view.scale, scaleY: backingScaleY * view.scale, offsetX: barPx, barPx, pillarboxed };
}
