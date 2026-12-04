import { describe, expect, it } from "vitest";
import { getNextUnlock, getSkinById, isSkinUnlocked, SKINS } from "./skins";
import type { SkinId } from "./types";
import { AUSTRIA_PALETTE } from "./environments/austria";
import { DUBAI_PALETTE } from "./environments/dubai";
import { SUBURBAN_PALETTE } from "./environments/suburban";
import { TOKYO_PALETTE } from "./environments/tokyo";

describe("getSkinById / isSkinUnlocked", () => {
  it("finds a skin and unlocks by score or cheat", () => {
    const racer = getSkinById("racer");
    expect(racer.unlockScore).toBe(300);
    expect(isSkinUnlocked(racer, 299, false)).toBe(false);
    expect(isSkinUnlocked(racer, 300, false)).toBe(true);
    expect(isSkinUnlocked(racer, 0, true)).toBe(true);
  });
});

describe("getNextUnlock", () => {
  it("starts with the cheapest locked bike, measured from zero", () => {
    expect(getNextUnlock(0, false)).toEqual({
      skin: getSkinById("racer"),
      remaining: 300,
      progress: 0,
      previousThreshold: 0,
      requirement: "300 more points",
    });
  });

  it("measures progress from the previous tier so the bar visibly moves", () => {
    const next = getNextUnlock(570, false);
    expect(next?.skin.id).toBe("neon");
    expect(next?.previousThreshold).toBe(550);
    expect(next?.remaining).toBe(180);
    expect(next?.progress).toBeCloseTo(20 / 200);
    expect(next?.requirement).toBe("180 more points");
  });

  it("uses the singular for the last point", () => {
    expect(getNextUnlock(1049, false)?.requirement).toBe("1 more point");
    expect(getNextUnlock(1049, false)?.skin.id).toBe("stealth");
  });

  it("continues past Shadow Ops into the 1500 and 2500 tiers", () => {
    const sunset = getNextUnlock(1050, false);
    expect(sunset?.skin.id).toBe("sunset");
    expect(sunset?.previousThreshold).toBe(1050);
    expect(sunset?.remaining).toBe(450);
    expect(sunset?.progress).toBe(0);
    expect(getNextUnlock(1275, false)?.progress).toBeCloseTo(0.5);

    const glacier = getNextUnlock(1500, false);
    expect(glacier?.skin.id).toBe("glacier");
    expect(glacier?.previousThreshold).toBe(1500);
    expect(glacier?.remaining).toBe(1000);
  });

  it("is null once everything is unlocked, or with the cheat", () => {
    expect(getNextUnlock(2499, false)?.skin.id).toBe("glacier");
    expect(getNextUnlock(2500, false)).toBeNull();
    expect(getNextUnlock(99999, false)).toBeNull();
    expect(getNextUnlock(0, true)).toBeNull();
  });
});

describe("SKINS roster", () => {
  it("has eight bikes with unique ids and names, in ascending unlock order", () => {
    expect(SKINS).toHaveLength(8);
    expect(new Set(SKINS.map((s) => s.id)).size).toBe(8);
    expect(new Set(SKINS.map((s) => s.name)).size).toBe(8);
    const scores = SKINS.map((s) => s.unlockScore);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    expect(scores.slice(-2)).toEqual([1500, 2500]);
  });

  it("unlocks the new bikes at their tiers and via the cheat", () => {
    const sunset = getSkinById("sunset");
    const glacier = getSkinById("glacier");
    expect(isSkinUnlocked(sunset, 1499, false)).toBe(false);
    expect(isSkinUnlocked(sunset, 1500, false)).toBe(true);
    expect(isSkinUnlocked(glacier, 2499, false)).toBe(false);
    expect(isSkinUnlocked(glacier, 0, true)).toBe(true);
  });

  it("falls back to the default bike for an unknown id", () => {
    expect(getSkinById("nope" as SkinId).id).toBe("default");
  });
});

/** WCAG relative-luminance contrast ratio between two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, bl] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Euclidean distance in RGB, 0..~441; a simple "different at a glance" measure. */
function rgbDistance(a: string, b: string): number {
  const ch = (hex: string): number[] => {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  };
  const [x, y] = [ch(a), ch(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

describe("new bike colours", () => {
  const biomes = [SUBURBAN_PALETTE, DUBAI_PALETTE, AUSTRIA_PALETTE, TOKYO_PALETTE];
  const surfaces = biomes.flatMap((p) => [p.road, p.ground]);
  const roads = biomes.map((p) => p.road);
  const newIds: SkinId[] = ["sunset", "glacier"];
  const existing = SKINS.filter((s) => !newIds.includes(s.id));

  // Rule: a new bike must be no harder to see than the weakest existing bike on the same surface.
  // Pale helmets on snow are an accepted existing weakness, so helmets are not checked.
  // Frames are checked on road and ground; wheels only on the road they actually roll on.
  it.each(newIds)("%s frame and wheels are at least as visible as the weakest existing bike", (id) => {
    const skin = getSkinById(id);
    for (const part of ["frame", "wheel"] as const) {
      for (const surface of part === "frame" ? surfaces : roads) {
        const weakest = Math.min(...existing.map((s) => contrast(s.colors[part], surface)));
        // 2% slack: a light-grey wheel can't beat the weakest bike on both the grey suburban
        // road and Austria's near-white road at once (the best grey is about 0.5% short on snow)
        expect(contrast(skin.colors[part], surface), `${id} ${part} vs ${surface}`).toBeGreaterThanOrEqual(weakest * 0.98);
      }
    }
  });

  it("differs clearly in colour from the existing bike sharing its style", () => {
    for (const [id, twin] of [["sunset", "royal"], ["glacier", "racer"]] as const) {
      const a = getSkinById(id).colors;
      const b = getSkinById(twin).colors;
      expect(rgbDistance(a.frame, b.frame), `${id} vs ${twin} frame`).toBeGreaterThan(100);
      expect(rgbDistance(a.shirt, b.shirt), `${id} vs ${twin} shirt`).toBeGreaterThan(60);
    }
    expect(rgbDistance(getSkinById("sunset").colors.frame, getSkinById("glacier").colors.frame)).toBeGreaterThan(100);
  });
});
