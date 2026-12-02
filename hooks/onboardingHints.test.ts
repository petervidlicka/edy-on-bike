import { describe, expect, it } from "vitest";
import type { GameEvent } from "@/game/events";
import { hintForEvent, type OnboardingHintId } from "./onboardingHints";

const trick = (sketchy: boolean): GameEvent => ({
  type: "trickLanded",
  label: "Backflip",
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
