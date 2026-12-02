import { describe, expect, it } from "vitest";
import { createRunStats } from "@/game/RunStats";
import { getSkinById } from "@/game/skins";
import { biomeEnvironment, buildRunCard, contrastRatio, isNewPersonalBest, pickHighlights, pickInk } from "./runCard";

const skin = getSkinById("racer");
const base = createRunStats("suburban");

describe("isNewPersonalBest", () => {
  it("matches the game-over header rule", () => {
    expect(isNewPersonalBest(500, 500)).toBe(true);
    expect(isNewPersonalBest(500, 400)).toBe(true);
    expect(isNewPersonalBest(300, 500)).toBe(false);
    expect(isNewPersonalBest(0, 0)).toBe(false);
  });
});

describe("pickHighlights", () => {
  it("falls back for a run with nothing notable", () => {
    expect(pickHighlights(base)).toEqual(["Just getting started"]);
  });

  it("ignores a x1.5 combo", () => {
    expect(pickHighlights({ ...base, bestComboMultiplier: 1.5, bestComboLinks: 2 })).toEqual(["Just getting started"]);
  });

  it("leads with the combo, then the furthest biome, and stops at two", () => {
    const stats = {
      ...base,
      bestComboMultiplier: 3,
      bestComboLinks: 5,
      biomes: ["suburban" as const, "dubai" as const, "austria" as const],
      bigAirs: 4,
    };
    expect(pickHighlights(stats)).toEqual(["×3 combo · 5 links", "Reached Snowy Austria"]);
  });

  it("says which lap a long run is on instead of claiming it only reached the first biome", () => {
    const lapped = ["suburban" as const, "dubai" as const, "austria" as const, "tokyo" as const, "suburban" as const];
    expect(pickHighlights({ ...base, biomes: lapped })).toEqual(["Lap 2 · Suburbs"]);
    expect(pickHighlights({ ...base, biomes: lapped.slice(0, 4) })).toEqual(["Reached Tokyo Nights"]);
  });

  it("counts tricks across kinds and pluralises", () => {
    const tally = { clean: 1, sketchy: 0, total: 1, bestCount: 1 };
    expect(pickHighlights({ ...base, tricks: { backflip: tally } })).toEqual(["1 trick landed"]);
    expect(pickHighlights({ ...base, tricks: { backflip: tally, superman: { ...tally, total: 2 } } })).toEqual(["3 tricks landed"]);
  });

  it("keeps fractional multipliers to one decimal", () => {
    expect(pickHighlights({ ...base, bestComboMultiplier: 2.5, bestComboLinks: 3 })[0]).toBe("×2.5 combo · 3 links");
  });
});

describe("buildRunCard", () => {
  it("shows the badge and personal-best share text on a new best", () => {
    const card = buildRunCard({ score: 420, bestScore: 420, skin, runStats: base });
    expect(card.badge).toBe("New personal best");
    expect(card.shareText).toContain("personal best");
    expect(card.scoreText).toBe("00420");
    expect(card.siteLabel).toBe("edyonbike.com");
    expect(card.shareUrl).toBe("https://edyonbike.com");
    expect(card.skinName).toBe(skin.name);
  });

  it("has no badge below the best and themes by the furthest biome", () => {
    const card = buildRunCard({ score: 100, bestScore: 900, skin, runStats: { ...base, biomes: ["suburban", "tokyo"] } });
    expect(card.badge).toBeNull();
    expect(card.biome).toBe("tokyo");
    expect(card.shareText).not.toContain("personal best");
  });
});

describe("pickInk", () => {
  it("reads at 4.5:1 or better over every biome's sky", () => {
    for (const biome of ["suburban", "dubai", "austria", "tokyo"] as const) {
      const { sky, skyBottom } = biomeEnvironment(biome).palette;
      const ink = pickInk(sky, skyBottom);
      expect(contrastRatio(ink, sky), biome).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(ink, skyBottom), biome).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("uses light text on the night sky", () => {
    const { sky, skyBottom } = biomeEnvironment("tokyo").palette;
    expect(pickInk(sky, skyBottom)).toBe("#ffffff");
  });
});
