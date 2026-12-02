/**
 * Pure swipe / tap recogniser for the right half of the touch screen. It knows nothing about the DOM:
 * feed it touch-down, move and up samples (CSS pixels, milliseconds) and it says when a touch has
 * become a tap or a swipe. Rule per touch: at most one jump (tap) and at most one trick (swipe), never
 * two of either. A tap that ends the touch (lift) is final; a tap fired by the hold timer keeps the
 * touch alive so a finger that rests and then flicks gives jump + trick, the natural sequence from the ground.
 */

/** The four swipe directions, named like the trick directions of the arrow keys and the D-pad. */
export type SwipeDirection = "Up" | "Down" | "Left" | "Right";

/** What a touch turned out to be. */
export type SwipeDecision =
  | { id: number; kind: "tap" }
  | { id: number; kind: "swipe"; direction: SwipeDirection };

/**
 * Finger travel (CSS px) from the swipe origin that counts as a swipe. Large enough that a
 * jittery tap never reads as one, small enough that a quick flick resolves while still in motion.
 * The origin is the touch-down point, or, after a hold-resolved tap, where the finger was when the hold fired.
 */
export const SWIPE_MIN_DISTANCE_PX = 28;

/**
 * Movement (CSS px) a finger may wander and still count as a tap or a hold. Fingers roll a few
 * pixels when pressing; 10 px absorbs that without swallowing the start of a swipe.
 */
export const TAP_DEADZONE_PX = 10;

/**
 * A swipe must reach {@link SWIPE_MIN_DISTANCE_PX} within this long of its origin time: touch-down for
 * a touch that has not fired a hold tap, or the moment the hold fired for one that has. With the 140 ms
 * hold it only bites in two cases: a finger that left the deadzone early but crawls (still under 28 px
 * after 350 ms), and, after a hold tap, a finger that rests a further 350 ms before moving. Such a slow
 * drag is a hesitant movement, not a flick, so it is ignored rather than guessed at.
 */
export const SWIPE_MAX_DURATION_MS = 350;

/**
 * The dominant axis must travel at least this many times the other axis. 1.5 is about 34 degrees
 * off the axis; closer to a diagonal than that is ambiguous, so the recogniser keeps waiting
 * (the finger may straighten out) instead of guessing.
 */
export const SWIPE_AXIS_RATIO = 1.5;

/**
 * A finger resting inside the deadzone this long is a tap (a pressed-and-held finger still jumps
 * promptly). Quick taps still jump on touchend, so only a held finger waits this long. It is not
 * shorter because deliberate swipes often rest 50-150 ms before moving, and Android delivers
 * touchmove frame-aligned, so a short timer can beat a queued move and turn a swipe into a jump.
 * Even then the touch keeps being tracked, so a late flick still yields its trick.
 */
export const TAP_HOLD_MS = 140;

interface TrackedTouch {
  /** Where and when the swipe is measured from: touch-down, or the hold tap. */
  originX: number;
  originY: number;
  originTime: number;
  /** Latest known position, so a hold tap can re-base the origin there. */
  lastX: number;
  lastY: number;
  /** True once the finger has left the deadzone, so neither a hold nor a lift can make it a tap. */
  leftDeadzone: boolean;
  /** True once the hold timer has produced the touch's tap; no second tap may follow. */
  tapped: boolean;
}

/** Stateful recogniser; one instance tracks every active touch by identifier. */
export interface SwipeRecognizer {
  /** Begins tracking a touch. */
  start(id: number, x: number, y: number, time: number): void;
  /** Feeds a move sample; returns a swipe the moment the touch becomes one. */
  move(id: number, x: number, y: number, time: number): SwipeDecision | null;
  /** Feeds touch-up; returns a swipe if the end point qualifies, else a tap if the finger stayed put and has not tapped already. */
  end(id: number, x: number, y: number, time: number): SwipeDecision | null;
  /**
   * The hold timer fired: returns a tap if the finger is still inside the deadzone. The touch stays
   * tracked for a swipe, measured from now. The timer is trusted, so `time` is not re-checked against
   * {@link TAP_HOLD_MS} (a timer can fire a fraction of a millisecond early against a coarsened clock).
   */
  hold(id: number, time: number): SwipeDecision | null;
  /** Forgets a touch (touchcancel) without a decision. */
  cancel(id: number): void;
  /** Forgets every touch (mode change, unmount). */
  reset(): void;
}

/**
 * Whether a touch that started at `x` belongs to the right half of a surface.
 * @param x - Client x of the touch-down point.
 * @param left - Left edge of the surface (canvas) in client coordinates.
 * @param width - Width of the surface.
 * @returns True when `x` is right of the mid-line.
 */
export function isRightHalf(x: number, left: number, width: number): boolean {
  return x - left >= width / 2;
}

/**
 * Dominant-axis direction of a displacement, or null when it is too diagonal to call.
 * @param dx - Horizontal travel (right positive).
 * @param dy - Vertical travel (down positive, as on screen).
 * @returns The direction, or null if neither axis dominates by {@link SWIPE_AXIS_RATIO}.
 */
export function classifyDirection(dx: number, dy: number): SwipeDirection | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax >= ay * SWIPE_AXIS_RATIO) return dx > 0 ? "Right" : "Left";
  if (ay >= ax * SWIPE_AXIS_RATIO) return dy > 0 ? "Down" : "Up";
  return null;
}

/** Swipe direction if the touch has travelled far enough, fast enough and clearly enough along one axis. */
function swipeAt(t: TrackedTouch, x: number, y: number, time: number): SwipeDirection | null {
  if (time - t.originTime > SWIPE_MAX_DURATION_MS) return null;
  const dx = x - t.originX;
  const dy = y - t.originY;
  if (Math.hypot(dx, dy) < SWIPE_MIN_DISTANCE_PX) return null;
  return classifyDirection(dx, dy);
}

/**
 * Creates a recogniser. Swipe mapping (screen direction, matching the arrow keys and D-pad):
 * down = backflip, up = frontflip, left = superman, right = no-hander.
 * @returns A fresh recogniser with no touches tracked.
 * @example
 * const r = createSwipeRecognizer();
 * r.start(0, 400, 200, 0);
 * r.move(0, 400, 160, 30); // { id: 0, kind: "swipe", direction: "Up" }
 */
export function createSwipeRecognizer(): SwipeRecognizer {
  const touches = new Map<number, TrackedTouch>();

  return {
    start(id, x, y, time) {
      touches.set(id, {
        originX: x,
        originY: y,
        originTime: time,
        lastX: x,
        lastY: y,
        leftDeadzone: false,
        tapped: false,
      });
    },

    move(id, x, y, time) {
      const t = touches.get(id);
      if (!t) return null;
      t.lastX = x;
      t.lastY = y;
      if (Math.hypot(x - t.originX, y - t.originY) > TAP_DEADZONE_PX) t.leftDeadzone = true;
      const direction = swipeAt(t, x, y, time);
      if (!direction) return null;
      touches.delete(id);
      return { id, kind: "swipe", direction };
    },

    end(id, x, y, time) {
      const t = touches.get(id);
      if (!t) return null;
      touches.delete(id);
      // A fast flick may lift beyond the threshold without a move sample that crossed it
      const direction = swipeAt(t, x, y, time);
      if (direction) return { id, kind: "swipe", direction };
      const inside = !t.leftDeadzone && Math.hypot(x - t.originX, y - t.originY) <= TAP_DEADZONE_PX;
      return inside && !t.tapped ? { id, kind: "tap" } : null;
    },

    hold(id, time) {
      const t = touches.get(id);
      if (!t || t.tapped || t.leftDeadzone) return null;
      t.tapped = true;
      t.originX = t.lastX;
      t.originY = t.lastY;
      t.originTime = time;
      return { id, kind: "tap" };
    },

    cancel(id) {
      touches.delete(id);
    },

    reset() {
      touches.clear();
    },
  };
}
