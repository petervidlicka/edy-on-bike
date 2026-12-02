/**
 * Unit tests for the backing-store sizing maths and the shared render-scale state.
 */
import { describe, expect, it } from "vitest";
import { BUDGET_SCALE_STEP, computeBackingSize, getRenderScale, MAX_BACKING_PIXELS, quantizeRenderScale, resolutionQuery, setRenderScale } from "./resolution";

describe("quantizeRenderScale", () => {
  it("rounds up to half steps so continuous resizes change it rarely", () => {
    expect(quantizeRenderScale(1)).toBe(1);
    expect(quantizeRenderScale(2)).toBe(2);
    expect(quantizeRenderScale(2.01)).toBe(2.5);
    expect(quantizeRenderScale(2.27)).toBe(2.5);
    expect(quantizeRenderScale(4.5)).toBe(4.5);
    expect(quantizeRenderScale(0.4)).toBe(1);
    expect(quantizeRenderScale(NaN)).toBe(1);
    const distinct = new Set<number>();
    for (let d = 2; d <= 4; d += 0.01) distinct.add(quantizeRenderScale(d));
    expect(distinct.size).toBeLessThanOrEqual(5);
  });
});

describe("computeBackingSize", () => {
  it("uses the device pixel ratio", () => {
    expect(computeBackingSize(390, 844, 1)).toMatchObject({ width: 390, height: 844, scale: 1 });
    expect(computeBackingSize(390, 844, 2)).toMatchObject({ width: 780, height: 1688, scale: 2 });
    expect(computeBackingSize(390, 844, 3)).toMatchObject({ width: 1170, height: 2532, scale: 3, scaleX: 3, scaleY: 3 });
  });

  it("caps the ratio at 3", () => {
    expect(computeBackingSize(300, 300, 4).scale).toBe(3);
  });

  it("treats a missing or invalid ratio as 1", () => {
    for (const dpr of [undefined, NaN, 0, -2, Infinity]) {
      expect(computeBackingSize(500, 400, dpr).scale).toBe(1);
    }
  });

  it("lowers the scale to the largest budget step that fits", () => {
    const r = computeBackingSize(2560, 1440, 3);
    // sqrt(8e6 / (2560*1440)) = 1.473, floored to the 0.25 step
    expect(r.scale).toBe(1.25);
    expect(r.width * r.height).toBeLessThanOrEqual(MAX_BACKING_PIXELS);
    const next = r.scale + BUDGET_SCALE_STEP;
    expect(2560 * 1440 * next * next).toBeGreaterThan(MAX_BACKING_PIXELS);
  });

  it("keeps the 3x cap inside the budget and never exceeds the ratio", () => {
    expect(computeBackingSize(1000, 500, 5).scale).toBe(3);
    expect(computeBackingSize(2000, 1000, 1.5).scale).toBe(1.5);
  });

  it("changes in steps while a big window resizes", () => {
    expect(computeBackingSize(2000, 1200, 3).scale).toBe(computeBackingSize(2001, 1200, 3).scale);
  });

  it("never goes below 1, even when 1x already exceeds the budget", () => {
    const r = computeBackingSize(5000, 3000, 2);
    expect(r.scale).toBe(1);
    expect(r.width).toBe(5000);
  });

  it("reports the exact per-axis scale after rounding", () => {
    const r = computeBackingSize(1001, 777, 1.5);
    expect(r.scaleX).toBeCloseTo(r.width / 1001, 10);
    expect(r.scaleY).toBeCloseTo(r.height / 777, 10);
  });

  it("handles zero-sized or invalid input without NaN or Infinity", () => {
    for (const [w, h] of [[0, 0], [0, 100], [100, 0], [NaN, 50], [-5, 50]]) {
      const r = computeBackingSize(w, h, 2);
      for (const v of Object.values(r)) expect(Number.isFinite(v)).toBe(true);
      expect(r.scaleX).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("render scale state", () => {
  it("reports a change only when the scale really moves", () => {
    try {
      expect(setRenderScale(2)).toBe(true);
      expect(setRenderScale(2.004)).toBe(false);
      expect(setRenderScale(2.006)).toBe(false);
      expect(getRenderScale()).toBe(2);
      expect(setRenderScale(NaN)).toBe(true);
      expect(getRenderScale()).toBe(1);
    } finally {
      setRenderScale(1);
    }
  });
});

describe("resolutionQuery", () => {
  it("builds a dppx query and falls back to 1", () => {
    expect(resolutionQuery(2)).toBe("(resolution: 2dppx)");
    expect(resolutionQuery(1.5)).toBe("(resolution: 1.5dppx)");
    expect(resolutionQuery(NaN)).toBe("(resolution: 1dppx)");
  });
});
