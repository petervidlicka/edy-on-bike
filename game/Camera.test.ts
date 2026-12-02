import { describe, expect, it } from "vitest";
import { Camera, cameraPivotX, getViewBounds, isZoomedOutHeight, MIN_CAMERA_ZOOM } from "./Camera";
import { REFERENCE_GROUND_Y } from "./worldReference";

const W = 1000;
const H = 600;
const GROUND = 450;

describe("getViewBounds", () => {
  it("is the canvas at 1× and widens around the pivot when zoomed out", () => {
    expect(cameraPivotX(W)).toBe(200);
    expect(getViewBounds(1, W, H, GROUND)).toEqual({ left: 0, right: W, top: 0, bottom: H });
    expect(getViewBounds(0.5, W, H, GROUND)).toEqual({ left: -200, right: 1800, top: -450, bottom: 750 });
  });
});

describe("Camera", () => {
  it("stays at 1× while the rider is below the top margin", () => {
    const camera = new Camera();
    camera.update(1000, GROUND - 100, GROUND);
    expect(camera.zoom).toBe(1);
  });

  it("zooms out no further than MIN_CAMERA_ZOOM and eases back to 1× with nothing to follow", () => {
    const camera = new Camera();
    camera.update(100_000, -100_000, GROUND); // a huge step converges on the target
    expect(camera.zoom).toBe(MIN_CAMERA_ZOOM);
    camera.update(100_000, null, GROUND);
    expect(camera.zoom).toBe(1);
  });

  it("zooms by the reference sky height, so every world height zooms the same for the same rider height", () => {
    const rise = REFERENCE_GROUND_Y * 1.4; // well past the phone's top margin
    const zooms = [REFERENCE_GROUND_Y, 450, 800].map((ground) => {
      const camera = new Camera();
      camera.update(100_000, ground - rise, ground);
      return camera.zoom;
    });
    expect(zooms[0]).toBeLessThan(1);
    expect(zooms[1]).toBe(zooms[0]);
    expect(zooms[2]).toBe(zooms[0]);
    // The phone is unchanged: 292 px of sky, zoom starts past 82% of it (239.44)
    expect(REFERENCE_GROUND_Y).toBe(292);
    const below = new Camera();
    below.update(100_000, REFERENCE_GROUND_Y - 239, REFERENCE_GROUND_Y);
    expect(below.zoom).toBe(1);
    const above = new Camera();
    above.update(100_000, REFERENCE_GROUND_Y - 292, REFERENCE_GROUND_Y);
    expect(above.zoom).toBeCloseTo(239.44 / 292, 9);
  });

  it("maps world points through the pivot and ground line", () => {
    const camera = new Camera();
    camera.zoom = 0.5;
    expect(camera.toScreen(200, GROUND, W, GROUND)).toEqual({ x: 200, y: GROUND });
    expect(camera.toScreen(1200, GROUND - 400, W, GROUND)).toEqual({ x: 700, y: GROUND - 200 });
    camera.reset();
    expect(camera.zoom).toBe(1);
  });
});

describe("isZoomedOutHeight", () => {
  const allowed = REFERENCE_GROUND_Y * (1 - 0.18);

  it("is false at and below the threshold and true above it, matching the zoom target", () => {
    for (const rise of [10, allowed - 1, allowed]) {
      expect(isZoomedOutHeight(GROUND - rise, GROUND)).toBe(false);
      const camera = new Camera();
      camera.update(100_000, GROUND - rise, GROUND);
      expect(camera.zoom).toBe(1);
    }
    const camera = new Camera();
    camera.update(100_000, GROUND - (allowed + 1), GROUND);
    expect(isZoomedOutHeight(GROUND - (allowed + 1), GROUND)).toBe(true);
    expect(camera.zoom).toBeLessThan(1);
  });

  it("depends only on the rise, not the world height", () => {
    for (const ground of [300, 450, 900]) {
      // Half a pixel either side of the threshold keeps float rounding out of the picture
      expect(isZoomedOutHeight(ground - allowed + 0.5, ground)).toBe(false);
      expect(isZoomedOutHeight(ground - allowed - 0.5, ground)).toBe(true);
    }
  });
});
