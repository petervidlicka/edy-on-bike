import { describe, expect, it } from "vitest";
import { APPROACH_HINT_DISTANCE, ApproachHintTrigger } from "./ApproachHintTrigger";

describe("ApproachHintTrigger", () => {
  it("stays quiet while the obstacle is out of range", () => {
    const trigger = new ApproachHintTrigger();
    expect(trigger.update("ramp", APPROACH_HINT_DISTANCE + 1)).toBe(false);
  });

  it("fires once when the obstacle enters range, then never again for that kind", () => {
    const trigger = new ApproachHintTrigger();
    expect(trigger.update("ramp", APPROACH_HINT_DISTANCE)).toBe(true);
    expect(trigger.update("ramp", 300)).toBe(false);
    expect(trigger.update("ramp", APPROACH_HINT_DISTANCE)).toBe(false);
  });

  it("tracks each kind separately", () => {
    const trigger = new ApproachHintTrigger();
    expect(trigger.update("ramp", 500)).toBe(true);
    expect(trigger.update("rideable", 500)).toBe(true);
  });

  it("ignores obstacles already passed", () => {
    const trigger = new ApproachHintTrigger();
    expect(trigger.update("rideable", -10)).toBe(false);
    expect(trigger.update("rideable", 400)).toBe(true);
  });

  it("re-arms on reset", () => {
    const trigger = new ApproachHintTrigger();
    trigger.update("ramp", 100);
    trigger.reset();
    expect(trigger.update("ramp", 100)).toBe(true);
  });
});
