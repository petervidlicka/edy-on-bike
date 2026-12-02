import { describe, expect, it } from "vitest";
import { parseChoice } from "./useStoredChoice";

const MODES = ["dpad", "swipe", "both"] as const;

describe("parseChoice", () => {
  it("returns an allowed stored value", () => {
    expect(parseChoice("swipe", MODES, "dpad")).toBe("swipe");
    expect(parseChoice("both", MODES, "dpad")).toBe("both");
  });

  it("falls back when nothing is stored", () => {
    expect(parseChoice(null, MODES, "dpad")).toBe("dpad");
  });

  it("falls back on unknown values", () => {
    expect(parseChoice("tilt", MODES, "dpad")).toBe("dpad");
    expect(parseChoice("", MODES, "dpad")).toBe("dpad");
    expect(parseChoice("SWIPE", MODES, "dpad")).toBe("dpad");
  });
});
