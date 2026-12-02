import { describe, expect, it } from "vitest";
import {
  SWIPE_MAX_DURATION_MS,
  SWIPE_MIN_DISTANCE_PX,
  TAP_DEADZONE_PX,
  TAP_HOLD_MS,
  classifyDirection,
  createSwipeRecognizer,
  isRightHalf,
} from "./swipeRecognizer";

describe("classifyDirection", () => {
  it("picks the dominant axis in screen coordinates", () => {
    expect(classifyDirection(0, 40)).toBe("Down");
    expect(classifyDirection(0, -40)).toBe("Up");
    expect(classifyDirection(-40, 5)).toBe("Left");
    expect(classifyDirection(40, -5)).toBe("Right");
  });

  it("rejects ambiguous diagonals", () => {
    expect(classifyDirection(30, 30)).toBeNull();
    expect(classifyDirection(30, -25)).toBeNull();
  });
});

describe("isRightHalf", () => {
  it("splits at the mid-line of the surface", () => {
    expect(isRightHalf(399, 0, 800)).toBe(false);
    expect(isRightHalf(400, 0, 800)).toBe(true);
    expect(isRightHalf(450, 100, 800)).toBe(false);
  });
});

describe("createSwipeRecognizer", () => {
  it("resolves a swipe as soon as the distance is passed, without touchend", () => {
    const r = createSwipeRecognizer();
    r.start(1, 500, 200, 0);
    expect(r.move(1, 500, 200 - (SWIPE_MIN_DISTANCE_PX - 1), 20)).toBeNull();
    expect(r.move(1, 500, 200 - SWIPE_MIN_DISTANCE_PX, 30)).toEqual({ id: 1, kind: "swipe", direction: "Up" });
  });

  it("keeps waiting on an ambiguous diagonal until it straightens out", () => {
    const r = createSwipeRecognizer();
    r.start(1, 0, 0, 0);
    expect(r.move(1, 30, 30, 20)).toBeNull();
    expect(r.move(1, 60, 32, 40)).toEqual({ id: 1, kind: "swipe", direction: "Right" });
  });

  it("ignores a drag that is too slow", () => {
    const r = createSwipeRecognizer();
    r.start(1, 0, 0, 0);
    expect(r.move(1, 0, 15, 100)).toBeNull();
    expect(r.move(1, 0, 60, SWIPE_MAX_DURATION_MS + 1)).toBeNull();
    expect(r.end(1, 0, 60, 500)).toBeNull();
  });

  it("makes at most one trick per touch", () => {
    const r = createSwipeRecognizer();
    r.start(1, 0, 0, 0);
    expect(r.move(1, 0, 40, 20)?.kind).toBe("swipe");
    expect(r.move(1, 0, 120, 40)).toBeNull();
    expect(r.end(1, 0, 120, 60)).toBeNull();
    expect(r.hold(1, 500)).toBeNull();
  });

  it("resolves a tap on touchend inside the deadzone", () => {
    const r = createSwipeRecognizer();
    r.start(1, 100, 100, 0);
    expect(r.move(1, 100 + TAP_DEADZONE_PX - 1, 100, 20)).toBeNull();
    expect(r.end(1, 103, 101, 40)).toEqual({ id: 1, kind: "tap" });
  });

  it("does not turn a short drag past the deadzone into a tap", () => {
    const r = createSwipeRecognizer();
    r.start(1, 100, 100, 0);
    r.move(1, 100, 100 + TAP_DEADZONE_PX + 5, 20);
    // finger returns to the start before lifting: still not a tap
    expect(r.end(1, 100, 100, 40)).toBeNull();
  });

  it("resolves a tap when the hold timer fires, and trusts the timer even if the clock reads early", () => {
    const r = createSwipeRecognizer();
    r.start(1, 100, 100, 0);
    expect(r.hold(1, TAP_HOLD_MS - 1)).toEqual({ id: 1, kind: "tap" });
  });

  it("hold-jump then lift without moving gives no second jump", () => {
    const r = createSwipeRecognizer();
    r.start(1, 100, 100, 0);
    expect(r.hold(1, TAP_HOLD_MS)).toEqual({ id: 1, kind: "tap" });
    expect(r.hold(1, TAP_HOLD_MS + 5)).toBeNull();
    expect(r.end(1, 102, 100, 400)).toBeNull();
  });

  it("rests past the hold time, then swipes: jump, then trick", () => {
    const r = createSwipeRecognizer();
    r.start(1, 100, 100, 0);
    expect(r.hold(1, TAP_HOLD_MS)?.kind).toBe("tap");
    expect(r.move(1, 100, 100 - 20, TAP_HOLD_MS + 20)).toBeNull();
    expect(r.move(1, 100, 100 - SWIPE_MIN_DISTANCE_PX, TAP_HOLD_MS + 40)).toEqual({
      id: 1,
      kind: "swipe",
      direction: "Up",
    });
    expect(r.end(1, 100, 40, TAP_HOLD_MS + 60)).toBeNull();
  });

  it("measures a post-hold swipe from the hold position and time", () => {
    const r = createSwipeRecognizer();
    r.start(1, 100, 100, 0);
    r.move(1, 106, 100, 50); // drifts inside the deadzone
    r.hold(1, TAP_HOLD_MS);
    // 32 px from the touch-down point but only 26 px from where the hold fired
    expect(r.move(1, 132, 100, TAP_HOLD_MS + 20)).toBeNull();
    expect(r.move(1, 134, 100, TAP_HOLD_MS + 30)).toEqual({ id: 1, kind: "swipe", direction: "Right" });
  });

  it("applies the swipe time limit from the hold, not from touchdown", () => {
    const r = createSwipeRecognizer();
    r.start(1, 0, 0, 0);
    r.hold(1, TAP_HOLD_MS);
    expect(r.move(1, 0, 40, TAP_HOLD_MS + SWIPE_MAX_DURATION_MS - 10)?.kind).toBe("swipe");
    const slow = createSwipeRecognizer();
    slow.start(1, 0, 0, 0);
    slow.hold(1, TAP_HOLD_MS);
    expect(slow.move(1, 0, 40, TAP_HOLD_MS + SWIPE_MAX_DURATION_MS + 10)).toBeNull();
  });

  it("does not call a finger that left the deadzone a hold", () => {
    const r = createSwipeRecognizer();
    r.start(1, 100, 100, 0);
    r.move(1, 100, 100 + TAP_DEADZONE_PX + 2, 30);
    expect(r.hold(1, TAP_HOLD_MS)).toBeNull();
  });

  it("swipes on touchend when moves stayed under the distance but the lift point is past it", () => {
    const r = createSwipeRecognizer();
    r.start(1, 500, 200, 0);
    expect(r.move(1, 500, 200 - 20, 10)).toBeNull();
    expect(r.end(1, 500, 200 - 35, 25)).toEqual({ id: 1, kind: "swipe", direction: "Up" });
  });

  it("swipes on touchend when no touchmove arrived at all", () => {
    const r = createSwipeRecognizer();
    r.start(1, 500, 200, 0);
    expect(r.end(1, 535, 202, 30)).toEqual({ id: 1, kind: "swipe", direction: "Right" });
  });

  it("does not swipe on touchend for an ambiguous or too-slow lift", () => {
    const r = createSwipeRecognizer();
    r.start(1, 0, 0, 0);
    expect(r.end(1, 30, 30, 20)).toBeNull();
    r.start(2, 0, 0, 0);
    expect(r.end(2, 0, 40, SWIPE_MAX_DURATION_MS + 1)).toBeNull();
  });

  it("tracks touches independently by identifier", () => {
    const r = createSwipeRecognizer();
    r.start(1, 500, 100, 0);
    r.start(2, 700, 100, 5);
    expect(r.move(2, 700 - 40, 100, 20)).toEqual({ id: 2, kind: "swipe", direction: "Left" });
    expect(r.end(1, 500, 100, 50)).toEqual({ id: 1, kind: "tap" });
  });

  it("ignores samples for unknown or cancelled touches", () => {
    const r = createSwipeRecognizer();
    expect(r.move(9, 0, 100, 10)).toBeNull();
    r.start(1, 0, 0, 0);
    r.cancel(1);
    expect(r.end(1, 0, 0, 10)).toBeNull();
    r.start(2, 0, 0, 0);
    r.reset();
    expect(r.hold(2, 500)).toBeNull();
  });
});
