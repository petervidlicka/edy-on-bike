import { describe, expect, it } from "vitest";
import { getHiddenEdges, getScrollLeftToCenter } from "./scrollEdges";

describe("getHiddenEdges", () => {
  it("flags only the end at the start of the scroller", () => {
    expect(getHiddenEdges(0, 600, 900)).toEqual({ start: false, end: true });
  });
  it("flags both edges in the middle", () => {
    expect(getHiddenEdges(100, 600, 900)).toEqual({ start: true, end: true });
  });
  it("flags only the start at the far end, ignoring sub-pixel rounding", () => {
    expect(getHiddenEdges(300, 600, 900)).toEqual({ start: true, end: false });
    expect(getHiddenEdges(299.5, 600, 900)).toEqual({ start: true, end: false });
  });
  it("flags nothing when everything fits", () => {
    expect(getHiddenEdges(0, 600, 600)).toEqual({ start: false, end: false });
  });
});

describe("getScrollLeftToCenter", () => {
  it("centres a middle card", () => {
    expect(getScrollLeftToCenter(400, 100, 600, 1000)).toBe(150);
  });
  it("clamps to the start and end", () => {
    expect(getScrollLeftToCenter(0, 100, 600, 1000)).toBe(0);
    expect(getScrollLeftToCenter(900, 100, 600, 1000)).toBe(400);
  });
  it("never goes negative when content fits", () => {
    expect(getScrollLeftToCenter(50, 100, 600, 500)).toBe(0);
  });
});
