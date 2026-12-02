import { describe, expect, it } from "vitest";
import { BigAirTrigger } from "./BigAirTrigger";

describe("BigAirTrigger", () => {
  it("fires once on the way up and not again while hovering around the threshold", () => {
    const t = new BigAirTrigger();
    expect(t.update(false, false)).toBe(false);
    expect(t.update(true, false)).toBe(true);
    expect(t.update(true, false)).toBe(false);
    expect(t.update(false, false)).toBe(false);
    expect(t.update(true, false)).toBe(false);
  });

  it("fires again on the next jump after landing", () => {
    const t = new BigAirTrigger();
    expect(t.update(true, false)).toBe(true);
    expect(t.update(false, true)).toBe(false);
    expect(t.update(true, false)).toBe(true);
  });

  it("does not fire on the ground and re-arms on reset", () => {
    const t = new BigAirTrigger();
    expect(t.update(true, true)).toBe(false);
    expect(t.update(true, false)).toBe(true);
    t.reset();
    expect(t.update(true, false)).toBe(true);
  });
});
