/**
 * Pure swipe / tap recogniser for the right half of the touch screen. It knows nothing about the DOM:
 * feed it touch-down, move and up samples (CSS pixels, milliseconds) and it says when a touch has
 * become a tap or a swipe. Each touch yields at most one decision, so a long drag never queues a
 * second trick and a swipe never ends in a jump.
 */

/** The four swipe directions, named like the trick directions of the arrow keys and the D-pad. */
export type SwipeDirection = "Up" | "Down" | "Left" | "Right";

/** What a touch turned out to be. */
export type SwipeDecision =
  | { id: number; kind: "tap" }
  | { id: number; kind: "swipe"; direction: SwipeDirection };

/**
 * Finger travel (CSS px) from the touch-down point that counts as a swipe. Large enough that a
 * jittery tap never reads as one, small enough that a quick flick resolves while still in motion.
 */
export const SWIPE_MIN_DISTANCE_PX = 28;

/**
 * Movement (CSS px) a finger may wander and still count as a tap or a hold. Fingers roll a few
 * pixels when pressing; 10 px absorbs that without swallowing the start of a swipe.
 */
export const TAP_DEADZONE_PX = 10;

/**
 * A swipe must reach {@link SWIPE_MIN_DISTANCE_PX} within this long of touch-down. A slower drag is a
 * hesitant movement rather than a flick, so it is ignored rather than guessed at.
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
 * promptly). A real swipe leaves the 10 px deadzone within roughly 10-30 ms, so 80 ms leaves a wide
 * margin before a held finger is called a tap, while capping the added jump latency at 80 ms.
 */
export const TAP_HOLD_MS = 80;

interface TrackedTouch {
  startX: number;
  startY: number;
  startTime: number;
  /** True once the finger has left the deadzone, so neither a hold nor a lift can make it a tap. */
  leftDeadzone: boolean;
}

/** Stateful recogniser; one instance tracks every active touch by identifier. */
export interface SwipeRecognizer {
  /** Begins tracking a touch. */
  start(id: number, x: number, y: number, time: number): void;
  /** Feeds a move sample; returns a decision the moment the touch becomes a swipe. */
  move(id: number, x: number, y: number, time: number): SwipeDecision | null;
  /** Feeds touch-up; returns a tap if the finger never left the deadzone. */
  end(id: number, x: number, y: number, time: number): SwipeDecision | null;
  /** Checks the hold-time rule; call it when the {@link TAP_HOLD_MS} timer fires. */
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

  /** Resolves a touch: it is dropped so every later sample for it is ignored. */
  const resolve = (id: number, decision: SwipeDecision): SwipeDecision => {
    touches.delete(id);
    return decision;
  };

  return {
    start(id, x, y, time) {
      touches.set(id, { startX: x, startY: y, startTime: time, leftDeadzone: false });
    },

    move(id, x, y, time) {
      const t = touches.get(id);
      if (!t) return null;
      const dx = x - t.startX;
      const dy = y - t.startY;
      const distance = Math.hypot(dx, dy);
      if (distance > TAP_DEADZONE_PX) t.leftDeadzone = true;
      // Too slow to be a flick (and, if it left the deadzone, too far to be a tap): ignore the rest
      if (time - t.startTime > SWIPE_MAX_DURATION_MS) return null;
      if (distance < SWIPE_MIN_DISTANCE_PX) return null;
      const direction = classifyDirection(dx, dy);
      return direction ? resolve(id, { id, kind: "swipe", direction }) : null;
    },

    end(id, x, y) {
      const t = touches.get(id);
      if (!t) return null;
      touches.delete(id);
      const inside = !t.leftDeadzone && Math.hypot(x - t.startX, y - t.startY) <= TAP_DEADZONE_PX;
      return inside ? { id, kind: "tap" } : null;
    },

    hold(id, time) {
      const t = touches.get(id);
      if (!t || t.leftDeadzone || time - t.startTime < TAP_HOLD_MS) return null;
      return resolve(id, { id, kind: "tap" });
    },

    cancel(id) {
      touches.delete(id);
    },

    reset() {
      touches.clear();
    },
  };
}
