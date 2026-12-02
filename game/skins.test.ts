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

describe("new bike colours", () => {
  const biomes = [SUBURBAN_PALETTE, DUBAI_PALETTE, AUSTRIA_PALETTE, TOKYO_PALETTE];
  const newSkins = [getSkinById("sunset"), getSkinById("glacier")];

  it("keeps each frame visible against every biome's road and ground", () => {
    for (const skin of newSkins) {
      for (const p of biomes) {
        expect(contrast(skin.colors.frame, p.road), `${skin.id} frame vs road ${p.road}`).toBeGreaterThanOrEqual(1.3);
        expect(contrast(skin.colors.frame, p.ground), `${skin.id} frame vs ground ${p.ground}`).toBeGreaterThanOrEqual(1.3);
      }
    }
  });

  it("keeps each wheel visible against every biome's road", () => {
    for (const skin of newSkins) {
      for (const p of biomes) {
        expect(contrast(skin.colors.wheel, p.road), `${skin.id} wheel vs road ${p.road}`).toBeGreaterThanOrEqual(1.4);
      }
    }
  });

  it("looks different from the bikes they recolour", () => {
    expect(contrast(getSkinById("glacier").colors.frame, getSkinById("racer").colors.frame)).toBeGreaterThan(1.2);
    expect(getSkinById("sunset").colors.frame).not.toBe(getSkinById("royal").colors.frame);
    expect(getSkinById("sunset").colors.frame).not.toBe(getSkinById("glacier").colors.frame);
  });
});
