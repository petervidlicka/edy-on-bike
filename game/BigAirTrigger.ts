/**
 * Once-per-jump gate for the `bigAir` event. Kept apart from the Engine so the arming rules
 * (fire on the upward crossing, re-arm only on the ground) can be tested without a canvas.
 */

/**
 * Zoom target at or below which a jump counts as big air. The camera starts zooming at a top-edge
 * rise of about 239 px, which a well-timed ground double jump (about 253 px, zoom about 0.95)
 * already crosses with barely visible effect. 0.85 needs a rise of about 282 px, so only ramp and
 * container launches (about 292 px and up) get the nervous line.
 */
export const BIG_AIR_ZOOM = 0.85;

/**
 * Fires once per airtime when the rider first climbs past the camera's zoom-out height.
 * Dipping back under the height mid-air does not re-arm it: only touching the ground does,
 * so a jump hovering around the threshold cannot announce itself twice.
 */
export class BigAirTrigger {
  private armed = true;

  /**
   * @param high - Whether the rider is currently above the camera's zoom-out height.
   * @param grounded - Whether the rider is on the ground.
   * @returns True on the single frame the event should fire.
   */
  update(high: boolean, grounded: boolean): boolean {
    if (grounded) {
      this.armed = true;
      return false;
    }
    if (high && this.armed) {
      this.armed = false;
      return true;
    }
    return false;
  }

  /** Re-arms for a fresh run or a revived rider. */
  reset(): void {
    this.armed = true;
  }
}
