import { describe, expect, it } from "vitest";
import { dustColorForRoad, lumaOf } from "./DustRenderer";
import { hexToRgb } from "../environments/colorLerp";

const ROADS: Record<string, string> = { suburban: "#7a7a78", dubai: "#8a8278", austria: "#dde7f0", tokyo: "#2b2a36" };

describe("dustColorForRoad", () => {
  for (const [biome, road] of Object.entries(ROADS)) {
    it(`contrasts with the ${biome} road by 20+ luma levels`, () => {
      const dust = dustColorForRoad(road);
      expect(Math.abs(lumaOf(...dust) - lumaOf(...hexToRgb(road)))).toBeGreaterThanOrEqual(20);
    });
  }

  it("darkens on a light road and lightens on a dark one", () => {
    expect(lumaOf(...dustColorForRoad(ROADS.austria))).toBeLessThan(lumaOf(...hexToRgb(ROADS.austria)));
    expect(lumaOf(...dustColorForRoad(ROADS.tokyo))).toBeGreaterThan(lumaOf(...hexToRgb(ROADS.tokyo)));
  });
});
