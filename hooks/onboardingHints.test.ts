import { describe, expect, it } from "vitest";
import type { GameEvent } from "@/game/events";
import { hintForEvent, isQueueable, QUEUED_HINT_MAX_AGE_MS, takeQueued, type OnboardingHintId } from "./onboardingHints";

const trick = (sketchy: boolean): GameEvent => ({
  type: "trickLanded",
  label: "Backflip",
  tricks: [{ id: "backflip", count: 1 }],
  points: 100,
  sketchy,
  big: false,
  multiplier: 1,
});

describe("hintForEvent", () => {
  const none = new Set<OnboardingHintId>();

  it("maps approaching obstacles to their hint", () => {
    expect(hintForEvent({ type: "obstacleApproaching", kind: "ramp" }, none)).toBe("ramp");
    expect(hintForEvent({ type: "obstacleApproaching", kind: "rideable" }, none)).toBe("rideable");
  });

  it("maps a clean trick landing to the trick hint", () => {
    expect(hintForEvent(trick(false), none)).toBe("trick");
  });

  it("ignores sketchy landings", () => {
    expect(hintForEvent(trick(true), none)).toBeNull();
  });

  it("ignores hints already seen", () => {
    expect(hintForEvent(trick(false), new Set<OnboardingHintId>(["trick"]))).toBeNull();
    expect(hintForEvent({ type: "obstacleApproaching", kind: "ramp" }, new Set<OnboardingHintId>(["ramp"]))).toBeNull();
  });

  it("ignores unrelated events", () => {
    expect(hintForEvent({ type: "revive" }, none)).toBeNull();
  });
});

describe("queued hints", () => {
  it("queues only approach hints", () => {
    expect(isQueueable("ramp")).toBe(true);
    expect(isQueueable("rideable")).toBe(true);
    expect(isQueueable("trick")).toBe(false);
  });

  it("releases a fresh queued hint and drops a stale or missing one", () => {
    expect(takeQueued({ id: "ramp", queuedAtMs: 100 }, 100 + QUEUED_HINT_MAX_AGE_MS)).toBe("ramp");
    expect(takeQueued({ id: "ramp", queuedAtMs: 100 }, 101 + QUEUED_HINT_MAX_AGE_MS)).toBeNull();
    expect(takeQueued(null, 0)).toBeNull();
  });
});
