import { describe, expect, it } from "vitest";
import { TAP_HOLD_MS } from "./swipeRecognizer";
import { createTouchRouter } from "./touchRouter";

/** A router wired to a fake clock and fake timers, recording the actions it fires. */
function setup() {
  let time = 0;
  let nextHandle = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  const log: string[] = [];
  const router = createTouchRouter({
    onJump: () => log.push("jump"),
    onTrick: (d) => log.push(`trick:${d}`),
    now: () => time,
    setTimer: (callback, ms) => {
      const handle = nextHandle++;
      timers.set(handle, { at: time + ms, callback });
      return handle;
    },
    clearTimer: (handle) => {
      timers.delete(handle as number);
    },
  });
  const advance = (ms: number) => {
    time += ms;
    for (const [handle, t] of [...timers]) {
      if (t.at <= time) {
        timers.delete(handle);
        t.callback();
      }
    }
  };
  return { router, log, advance, timers };
}

const LEFT = 0;
const WIDTH = 800;

describe("createTouchRouter", () => {
  it("jumps instantly for the left half and never starts a timer", () => {
    const { router, log, timers } = setup();
    router.touchStart([{ id: 1, x: 100, y: 100 }], LEFT, WIDTH);
    expect(log).toEqual(["jump"]);
    expect(timers.size).toBe(0);
  });

  it("splits at the midline", () => {
    const { router, log } = setup();
    router.touchStart([{ id: 1, x: 399, y: 100 }], LEFT, WIDTH);
    expect(log).toEqual(["jump"]);
    router.touchStart([{ id: 2, x: 400, y: 100 }], LEFT, WIDTH);
    expect(log).toEqual(["jump"]); // right half waits for a decision
  });

  it("jumps once for a tap on the right half, at touchend", () => {
    const { router, log, advance, timers } = setup();
    router.touchStart([{ id: 1, x: 600, y: 100 }], LEFT, WIDTH);
    advance(40);
    router.touchEnd([{ id: 1, x: 600, y: 100 }]);
    expect(log).toEqual(["jump"]);
    expect(timers.size).toBe(0);
    advance(500);
    expect(log).toEqual(["jump"]);
  });

  it("gives one jump and one trick for rest-then-swipe, and no jump on lift", () => {
    const { router, log, advance } = setup();
    router.touchStart([{ id: 1, x: 600, y: 100 }], LEFT, WIDTH);
    advance(TAP_HOLD_MS);
    expect(log).toEqual(["jump"]);
    advance(20);
    router.touchMove([{ id: 1, x: 600, y: 60 }]);
    expect(log).toEqual(["jump", "trick:Up"]);
    router.touchMove([{ id: 1, x: 600, y: 0 }]);
    router.touchEnd([{ id: 1, x: 600, y: 0 }]);
    expect(log).toEqual(["jump", "trick:Up"]);
  });

  it("a swipe before the hold timer cancels the timer, so no jump follows", () => {
    const { router, log, advance, timers } = setup();
    router.touchStart([{ id: 1, x: 600, y: 100 }], LEFT, WIDTH);
    advance(20);
    router.touchMove([{ id: 1, x: 560, y: 100 }]);
    expect(log).toEqual(["trick:Left"]);
    expect(timers.size).toBe(0);
    advance(500);
    expect(log).toEqual(["trick:Left"]);
  });

  it("keeps a right-half swipe independent of a left-half tap", () => {
    const { router, log, advance } = setup();
    router.touchStart([{ id: 1, x: 600, y: 100 }], LEFT, WIDTH);
    router.touchStart([{ id: 2, x: 100, y: 100 }], LEFT, WIDTH);
    advance(10);
    router.touchMove([{ id: 1, x: 600, y: 140 }]);
    router.touchEnd([{ id: 2, x: 100, y: 100 }]);
    expect(log).toEqual(["jump", "trick:Down"]);
  });

  it("cancel and dispose clear every timer", () => {
    const { router, log, advance, timers } = setup();
    router.touchStart(
      [
        { id: 1, x: 600, y: 100 },
        { id: 2, x: 700, y: 100 },
        { id: 3, x: 650, y: 100 },
      ],
      LEFT,
      WIDTH,
    );
    expect(timers.size).toBe(3);
    router.touchCancel([{ id: 1, x: 600, y: 100 }]);
    expect(timers.size).toBe(2);
    router.dispose();
    expect(timers.size).toBe(0);
    advance(1000);
    expect(log).toEqual([]);
  });
});
