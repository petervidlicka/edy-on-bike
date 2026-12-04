import { describe, expect, it } from "vitest";
import { ObstacleType } from "@/game/types";
import { hapticForGameEvent } from "./useHapticFeedback";

describe("hapticForGameEvent", () => {
  it("maps trick landings by sketchiness, size, and combo multiplier", () => {
    const base = {
      type: "trickLanded" as const,
      label: "Backflip",
      tricks: [{ id: "backflip" as const, count: 1 }],
      points: 40,
      sketchy: false,
      big: false,
      multiplier: 1,
    };
    expect(hapticForGameEvent(base)).toBe("land");
    expect(hapticForGameEvent({ ...base, big: true })).toBe("bigLand");
    expect(hapticForGameEvent({ ...base, multiplier: 3 })).toBe("bigLand");
    // Sketchy landings always get a light tap even on a high multiplier or big trick
    expect(hapticForGameEvent({ ...base, sketchy: true, big: true, multiplier: 4 })).toBe("tap");
  });

  it("buzzes lightly for big air and uses notifications for crashes and revives", () => {
    expect(hapticForGameEvent({ type: "bigAir" })).toBe("tap");
    expect(hapticForGameEvent({ type: "crash", variant: "classic" })).toBe("crash");
    expect(hapticForGameEvent({ type: "revive" })).toBe("success");
  });

  it("stays silent for companion and non-impact events to avoid double-buzzing", () => {
    expect(hapticForGameEvent({ type: "runStart", ranked: true })).toBeNull();
    expect(hapticForGameEvent({ type: "comboChanged", links: 2, multiplier: 1.5 })).toBeNull();
    expect(hapticForGameEvent({ type: "comboEnded", links: 3, multiplier: 2, total: 120, reason: "expired" })).toBeNull();
    expect(hapticForGameEvent({ type: "grindEnded", obstacle: ObstacleType.BUS_STOP, points: 50 })).toBeNull();
    expect(hapticForGameEvent({ type: "biomeChanged", biome: "dubai" })).toBeNull();
    expect(hapticForGameEvent({ type: "obstacleApproaching", kind: "ramp" })).toBeNull();
  });
});
