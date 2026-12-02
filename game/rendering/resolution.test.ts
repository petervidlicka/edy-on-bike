import { describe, expect, it, vi } from "vitest";
import { computeBackingSize, getRenderScale, MAX_BACKING_PIXELS, onRenderScaleChange, setRenderScale } from "./resolution";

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

  it("lowers the scale on a large window to fit the budget", () => {
    const r = computeBackingSize(2560, 1440, 3);
    expect(r.scale).toBeLessThan(3);
    expect(r.scale).toBeGreaterThanOrEqual(1);
    expect(r.width * r.height).toBeLessThanOrEqual(MAX_BACKING_PIXELS * 1.001);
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
  it("notifies listeners only on a real change", () => {
    const fn = vi.fn();
    const off = onRenderScaleChange(fn);
    setRenderScale(2);
    setRenderScale(2.001);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(getRenderScale()).toBe(2);
    setRenderScale(NaN);
    expect(getRenderScale()).toBe(1);
    expect(fn).toHaveBeenCalledTimes(2);
    off();
    setRenderScale(3);
    expect(fn).toHaveBeenCalledTimes(2);
    setRenderScale(1);
  });
});
