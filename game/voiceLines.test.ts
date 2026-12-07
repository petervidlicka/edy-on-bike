import { describe, expect, it } from "vitest";
import { clipKeysFor, voiceCueFor, VOICE_EVENTS } from "./voiceLines";

describe("bigAir voice line", () => {
  it("maps the bigAir event to a bigAir cue", () => {
    expect(voiceCueFor({ type: "bigAir" })).toEqual({ event: "bigAir" });
  });

  it("uses the big-air clip key", () => {
    expect(clipKeysFor({ event: "bigAir" })).toEqual(["big-air"]);
  });

  it("is not holdable, so it is never said late; other events default to holdable", () => {
    expect(VOICE_EVENTS.bigAir.holdable).toBe(false);
    expect(VOICE_EVENTS.runStart.holdable).toBeUndefined();
  });

  it("sits between runStart and sketchy in priority", () => {
    expect(VOICE_EVENTS.bigAir).toMatchObject({ chance: 0.7, priority: 45 });
    expect(VOICE_EVENTS.bigAir.priority).toBeLessThan(VOICE_EVENTS.sketchy.priority);
    expect(VOICE_EVENTS.bigAir.priority).toBeGreaterThan(VOICE_EVENTS.runStart.priority);
  });
});
