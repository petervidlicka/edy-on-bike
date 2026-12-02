/**
 * The fixed reference view every device shows at minimum. Lives outside `rendering/` because
 * game logic (the camera's zoom threshold) depends on it as well as the viewport maths.
 */
import { GROUND_RATIO } from "./constants";

/** World width, in world units, of the reference view (iPhone 12-14 landscape, where the game was tuned). */
export const REFERENCE_WIDTH = 844;

/** World height, in world units, of the reference view. */
export const REFERENCE_HEIGHT = 390;

/**
 * Widest world we ever draw: 2.4:1 of the reference height (390 * 2.4 = 936). Past this
 * the extra width would let ultrawide players see much further ahead than everyone else,
 * so the view is centred and the leftover strips are letterboxed (pillarboxed).
 */
export const MAX_WORLD_WIDTH = 936;

/**
 * Road y of the reference view (same `floor` as the Engine's groundY). Used wherever a
 * threshold must be identical on every device regardless of how tall its world is.
 */
export const REFERENCE_GROUND_Y = Math.floor(REFERENCE_HEIGHT * GROUND_RATIO);
