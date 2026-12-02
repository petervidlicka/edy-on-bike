/**
 * Once-per-run gate for the `obstacleApproaching` event. Kept apart from the Engine so the
 * "first one in range, never twice" rule can be tested without a canvas.
 */

/** The obstacle families a first-time hint exists for. */
export type ApproachKind = "ramp" | "rideable";

/**
 * How far ahead of the rider (world units, measured to the obstacle's near edge) the hint fires.
 * Speed runs from 5 to 7.5 units per 60 fps frame (300 to 450 units/s), so 650 units gives about
 * 2.2 s of lead at the start and 1.4 s at top speed: enough to read two or three words and still
 * line up a jump. It stays under the roughly 675 units the narrowest view shows ahead of the
 * rider (the 844 unit reference view minus the rider's 20% inset), so the hint does not fire
 * for an obstacle the player cannot see yet.
 */
export const APPROACH_HINT_DISTANCE = 650;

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

  /** Re-arms both kinds for a fresh run. A revive keeps them spent. */
  reset(): void {
    this.fired.clear();
  }
}
