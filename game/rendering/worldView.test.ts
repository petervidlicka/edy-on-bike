/**
 * Unit tests for the virtual-viewport maths: world size, scale and pillarbox rectangle per
 * window size, and the Engine's per-frame base transform.
 */
import { describe, expect, it } from "vitest";
import { MAX_WORLD_WIDTH, REFERENCE_HEIGHT, REFERENCE_WIDTH } from "../worldReference";
import { computeBaseTransform, computeWorldView } from "./worldView";

describe("computeWorldView edges and invariants", () => {
  it("is exactly at the cap with no bars at 936 x 390", () => {
    const v = computeWorldView(936, 390);
    expect(v.worldW).toBe(936);
    expect(v.offsetX).toBe(0);
    expect(v.viewW).toBe(936);
  });

  it("starts pillarboxing just past the cap: 937 x 390 gives 0.5 px bars", () => {
    const v = computeWorldView(937, 390);
    expect(v.worldW).toBe(936);
    expect(v.offsetX).toBeCloseTo(0.5, 12);
    expect(v.viewW).toBeCloseTo(936, 12);
  });

  it("is continuous across the reference aspect", () => {
    const a = computeWorldView(844, 390);
    const wide = computeWorldView(844 + 1e-6, 390);
    const narrow = computeWorldView(844 - 1e-6, 390);
    for (const v of [wide, narrow]) {
      expect(v.worldW).toBeCloseTo(a.worldW, 4);
      expect(v.worldH).toBeCloseTo(a.worldH, 4);
      expect(v.scale).toBeCloseTo(a.scale, 6);
    }
  });

  it("holds its invariants over a sweep of sizes", () => {
    for (let w = 100; w <= 4200; w += 137) {
      for (let h = 100; h <= 2200; h += 89) {
        const v = computeWorldView(w, h);
        expect(v.scale).toBeGreaterThan(0);
        expect(v.worldW).toBeGreaterThanOrEqual(REFERENCE_WIDTH - 1e-9);
        expect(v.worldW).toBeLessThanOrEqual(MAX_WORLD_WIDTH + 1e-9);
        expect(v.worldH).toBeGreaterThanOrEqual(REFERENCE_HEIGHT - 1e-9);
        expect(v.offsetX * 2 + v.viewW).toBeCloseTo(w, 6);
        expect(v.viewH).toBe(h);
        // The drawn area is exactly the world at this scale
        expect(v.worldW * v.scale).toBeCloseTo(v.viewW, 6);
        expect(v.worldH * v.scale).toBeCloseTo(v.viewH, 6);
      }
    }
  });
});

describe("computeBaseTransform", () => {
  it("is a plain device scale with no bars on the reference view", () => {
    expect(computeBaseTransform(computeWorldView(844, 390), 2, 2, 1688)).toEqual({ scaleX: 2, scaleY: 2, offsetX: 0, barPx: 0, pillarboxed: false });
  });

  it("multiplies device and world scale", () => {
    const t = computeBaseTransform(computeWorldView(1920, 1080), 2, 2, 3840);
    expect(t.scaleX).toBeCloseTo(2 * (1920 / 844), 12);
    expect(t.barPx).toBe(0);
  });

  it("rounds the bar to whole device pixels and flags pillarboxing", () => {
    const view = computeWorldView(3840, 1440);
    const t = computeBaseTransform(view, 1, 1, 3840);
    expect(t.pillarboxed).toBe(true);
    expect(Number.isInteger(t.barPx)).toBe(true);
    expect(t.barPx).toBe(Math.round(view.offsetX));
    expect(t.offsetX).toBe(t.barPx);
  });

  it("keeps pillarboxed set when the bar rounds to 0 px, so the sliver is still painted", () => {
    const view = computeWorldView(936.9, 390); // 0.45 px per side at dpr 1
    expect(view.offsetX).toBeGreaterThan(0);
    const t = computeBaseTransform(view, 1, 1, 937);
    expect(t.barPx).toBe(0);
    expect(t.pillarboxed).toBe(true);
  });

  it("never lets a bar exceed half the backing store", () => {
    const t = computeBaseTransform({ ...computeWorldView(3840, 1440), offsetX: 5000 }, 1, 1, 100);
    expect(t.barPx).toBe(50);
  });
});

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
