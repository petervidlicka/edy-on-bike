/**
 * Per-touch routing for the swipe control modes, kept free of the DOM so it can be tested: which
 * touches jump instantly (left half), which go through the swipe recogniser (right half), and the
 * hold timers that turn a resting right-half finger into a tap. The input hook only translates
 * browser touch events into these calls and supplies the clock and timers.
 */
import {
  TAP_HOLD_MS,
  createSwipeRecognizer,
  isRightHalf,
  type SwipeDecision,
  type SwipeDirection,
} from "./swipeRecognizer";

/** One finger's position, in client CSS pixels. */
export interface TouchPoint {
  id: number;
  x: number;
  y: number;
}

/** What the router needs from its environment. */
export interface TouchRouterDeps {
  /** Fire one jump. */
  onJump: () => void;
  /** Fire one trick. */
  onTrick: (direction: SwipeDirection) => void;
  /** Monotonic clock in ms. */
  now: () => number;
  /** Schedule a timer (setTimeout-compatible). */
  setTimer: (callback: () => void, ms: number) => unknown;
  /** Cancel a timer returned by `setTimer`. */
  clearTimer: (handle: unknown) => void;
}

/** Touch-event entry points; each takes the changed touches of one browser event. */
export interface TouchRouter {
  /** New touches, with the surface's left edge and width for the left/right split. */
  touchStart(points: TouchPoint[], left: number, width: number): void;
  touchMove(points: TouchPoint[]): void;
  touchEnd(points: TouchPoint[]): void;
  touchCancel(points: TouchPoint[]): void;
  /** Stops every timer and forgets every touch (unmount, mode change). */
  dispose(): void;
}

/**
 * Creates a router. Left-half touches jump at once (one jump per event, however many fingers);
 * right-half touches jump on a tap decision and do a trick on a swipe decision, so each touch gives
 * at most one jump and one trick.
 * @param deps - Actions, clock and timers.
 * @returns The router.
 */
export function createTouchRouter({ onJump, onTrick, now, setTimer, clearTimer }: TouchRouterDeps): TouchRouter {
  const recognizer = createSwipeRecognizer();
  const holdTimers = new Map<number, unknown>();

  const clearHold = (id: number) => {
    if (holdTimers.has(id)) clearTimer(holdTimers.get(id));
    holdTimers.delete(id);
  };

  const apply = (decision: SwipeDecision | null) => {
    if (!decision) return;
    if (decision.kind === "tap") onJump();
    else onTrick(decision.direction);
  };

  return {
    touchStart(points, left, width) {
      let jumpNow = false;
      for (const { id, x, y } of points) {
        if (!isRightHalf(x, left, width)) {
          jumpNow = true; // the left half always jumps instantly
          continue;
        }
        recognizer.start(id, x, y, now());
        clearHold(id);
        holdTimers.set(
          id,
          setTimer(() => {
            holdTimers.delete(id);
            apply(recognizer.hold(id, now()));
          }, TAP_HOLD_MS),
        );
      }
      if (jumpNow) onJump();
    },

    touchMove(points) {
      for (const { id, x, y } of points) {
        const decision = recognizer.move(id, x, y, now());
        // A swipe ends the touch, so its pending hold timer must not fire a jump afterwards
        if (decision) clearHold(id);
        apply(decision);
      }
    },

    touchEnd(points) {
      for (const { id, x, y } of points) {
        clearHold(id);
        apply(recognizer.end(id, x, y, now()));
      }
    },

    touchCancel(points) {
      for (const { id } of points) {
        recognizer.cancel(id);
        clearHold(id);
      }
    },

    dispose() {
      holdTimers.forEach((handle) => clearTimer(handle));
      holdTimers.clear();
      recognizer.reset();
    },
  };
}
