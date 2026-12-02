/**
 * Virtual viewport: maps the real window (CSS px) onto a device-independent "world"
 * the game is laid out in. The game was tuned on an iPhone in landscape, so that view
 * (844 x 390 world units) is the reference every screen shows at minimum. Fixing it
 * means a 1920-px desktop sees the same distance ahead of the rider as a phone does
 * (so reaction time is equal, and multiplayer between the two is fair) and sprites are
 * the same share of the screen everywhere. Pure maths only; the Engine owns the canvas.
 */

/** World width, in world units, of the reference view (iPhone 12-14 landscape). */
export const REFERENCE_WIDTH = 844;

/** World height, in world units, of the reference view. */
export const REFERENCE_HEIGHT = 390;

/**
 * Widest world we ever draw: 2.4:1 of the reference height (390 * 2.4 = 936). Past this
 * the extra width would let ultrawide players see much further ahead than everyone else,
 * so the view is centred and the leftover strips are letterboxed (pillarboxed).
 */
export const MAX_WORLD_WIDTH = 936;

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
