/**
 * Once-per-run gate for the `obstacleApproaching` event. Kept apart from the Engine so the
 * "first one in range, never twice" rule can be tested without a canvas.
 */
import { PLAYER_WIDTH, PLAYER_X_RATIO } from "./constants";
import { REFERENCE_WIDTH } from "./worldReference";

/** The obstacle families a first-time hint exists for. */
export type ApproachKind = "ramp" | "rideable";

/** Breathing room (world units) so the obstacle is already on screen, not at the very edge, when the hint appears. */
const APPROACH_MARGIN = 25;

/**
 * World units visible ahead of the rider's front on the narrowest world we draw (the 844 unit
 * reference view): 844 - floor(844 * 0.2) - 64 = 612. Wider screens see further.
 */
export const VISIBLE_AHEAD_MIN = REFERENCE_WIDTH - Math.floor(REFERENCE_WIDTH * PLAYER_X_RATIO) - PLAYER_WIDTH;

/**
 * How far ahead of the rider (world units, to the obstacle's near edge) the hint fires: the
 * visible span minus a margin, so it never fires for an obstacle the player cannot see yet.
 * That is 587 units, about 2.0 s of lead at the start speed (5 units per 60 fps frame, 300/s)
 * and 1.3 s at top speed (7.5 per frame, 450/s): enough to read two or three words and line up a jump.
 */
export const APPROACH_HINT_DISTANCE = VISIBLE_AHEAD_MIN - APPROACH_MARGIN;

/**
 * Fires at most once per kind per run, the first time such an obstacle is within
 * `APPROACH_HINT_DISTANCE` ahead. Obstacles already beside or behind the rider never fire.
 */
export class ApproachHintTrigger {
  private fired = new Set<ApproachKind>();

  /**
   * @param kind - Family of the obstacle being checked.
   * @param distanceAhead - World units from the rider's front to the obstacle's near edge; negative once passed.
   * @returns True on the single call the event should fire for this kind.
   */
  update(kind: ApproachKind, distanceAhead: number): boolean {
    if (this.fired.has(kind)) return false;
    if (distanceAhead < 0 || distanceAhead > APPROACH_HINT_DISTANCE) return false;
    this.fired.add(kind);
    return true;
  }

  /** True once every kind has fired, so callers can stop scanning for the rest of the run. */
  get done(): boolean {
    return this.fired.size === 2;
  }

  /** Re-arms both kinds for a fresh run. A revive keeps them spent. */
  reset(): void {
    this.fired.clear();
  }
}
