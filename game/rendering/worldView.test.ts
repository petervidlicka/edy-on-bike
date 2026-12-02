import { describe, expect, it } from "vitest";
import { computeWorldView, MAX_WORLD_WIDTH, REFERENCE_HEIGHT, REFERENCE_WIDTH } from "./worldView";

describe("computeWorldView", () => {
  it("is exactly the identity on the 844 x 390 reference", () => {
    expect(computeWorldView(844, 390)).toEqual({ worldW: 844, worldH: 390, scale: 1, offsetX: 0, offsetY: 0, viewW: 844, viewH: 390 });
  });

  it("keeps world width at exactly 844 on narrower-than-reference aspects", () => {
    const v = computeWorldView(1920, 1080);
    expect(v.worldW).toBe(REFERENCE_WIDTH);
    expect(v.worldH).toBeCloseTo((844 * 1080) / 1920, 9);
    expect(v.scale).toBeCloseTo(1920 / 844, 12);
    expect(v.offsetX).toBe(0);
    expect(computeWorldView(2560, 1440).worldH).toBeCloseTo(474.75, 9);
    // iPads
    expect(computeWorldView(1366, 1024)).toMatchObject({ worldW: 844, offsetX: 0 });
    expect(computeWorldView(1366, 1024).worldH).toBeCloseTo((844 * 1024) / 1366, 9);
    expect(computeWorldView(1024, 768).worldH).toBeCloseTo(633, 9);
    // Small phone (aspect 1.78): width-limited, so it sees more sky/ground, not less road
    const small = computeWorldView(667, 375);
    expect(small.worldW).toBe(844);
    expect(small.worldH).toBeCloseTo((844 * 375) / 667, 9);
    expect(small.scale).toBeCloseTo(667 / 844, 12);
  });

  it("keeps world height at exactly 390 and widens on wider-than-reference aspects", () => {
    const a = computeWorldView(932, 430);
    expect(a.worldH).toBe(REFERENCE_HEIGHT);
    expect(a.scale).toBeCloseTo(430 / 390, 12);
    expect(a.worldW).toBeCloseTo((932 * 390) / 430, 9);
    const b = computeWorldView(852, 393);
    expect(b.worldH).toBe(390);
    expect(b.worldW).toBeCloseTo((852 * 390) / 393, 9);
    expect(b.offsetX).toBe(0);
    expect(b.viewW).toBe(852);
  });

  it("fills a 3440 x 1440 ultrawide (2.39:1) just under the cap, without bars", () => {
    const v = computeWorldView(3440, 1440);
    expect(v.worldW).toBeCloseTo((3440 * 390) / 1440, 9); // ~931.7
    expect(v.worldW).toBeLessThan(MAX_WORLD_WIDTH);
    expect(v.offsetX).toBe(0);
    expect(v.viewW).toBe(3440);
  });

  it("caps at 936 world units and centres the drawn area when wider than 2.4:1", () => {
    const v = computeWorldView(3840, 1440); // 2.67:1
    expect(v.worldW).toBe(MAX_WORLD_WIDTH);
    expect(v.worldH).toBe(REFERENCE_HEIGHT);
    expect(v.scale).toBeCloseTo(1440 / 390, 12);
    expect(v.viewW).toBeCloseTo(936 * (1440 / 390), 9);
    expect(v.offsetX).toBeCloseTo((3840 - v.viewW) / 2, 9);
    expect(v.offsetX).toBeGreaterThan(0);
    expect(v.offsetX * 2 + v.viewW).toBeCloseTo(3840, 9);
    expect(v.viewH).toBe(1440);
    expect(v.offsetY).toBe(0);
  });

  it("shows a taller world on a portrait-ish desktop window", () => {
    const v = computeWorldView(800, 900);
    expect(v.worldW).toBe(844);
    expect(v.worldH).toBeCloseTo((844 * 900) / 800, 9);
    expect(v.scale).toBeCloseTo(800 / 844, 12);
  });

  it("never returns NaN or Infinity for degenerate sizes", () => {
    for (const [w, h] of [[0, 0], [0, 400], [400, 0], [-5, 100], [NaN, 100], [100, Infinity], [1, 1], [0.5, 0.25]] as const) {
      const v = computeWorldView(w, h);
      for (const n of Object.values(v)) expect(Number.isFinite(n)).toBe(true);
      expect(v.worldW).toBeGreaterThan(0);
      expect(v.worldH).toBeGreaterThan(0);
    }
    expect(computeWorldView(0, 0).scale).toBe(0);
  });
});
