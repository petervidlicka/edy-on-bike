/**
 * Once-per-jump gate for the `bigAir` event. Kept apart from the Engine so the arming rules
 * (fire on the upward crossing, re-arm only on the ground) can be tested without a canvas.
 */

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
