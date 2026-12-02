import { describe, expect, it } from "vitest";
import { applyGameEvent, createRunStats, landingKey, markUnranked } from "./RunStats";
import type { RunContext, RunStats } from "./RunStats";
import type { GameEvent, TrickPart } from "./events";
import { ObstacleType } from "./types";

const CTX: RunContext = { biome: "suburban", mode: "single" };

function run(events: GameEvent[], stats = createRunStats("suburban")): RunStats {
  return events.reduce((s, e) => applyGameEvent(s, e, CTX), stats);
}

function landed(tricks: TrickPart[], over: { sketchy?: boolean; points?: number; multiplier?: number } = {}): GameEvent {
  return { type: "trickLanded", label: "x", tricks, points: over.points ?? 100, sketchy: over.sketchy ?? false, big: false, multiplier: over.multiplier ?? 1 };
}

const BACKFLIP = (count: number): TrickPart => ({ id: "backflip", count });
const SUPERMAN = (count: number): TrickPart => ({ id: "superman", count });

describe("landingKey", () => {
  it("sorts by id and includes counts", () => {
    expect(landingKey([SUPERMAN(1), BACKFLIP(2)])).toBe("backflip:2+superman:1");
    expect(landingKey([BACKFLIP(2), SUPERMAN(1)])).toBe("backflip:2+superman:1");
    expect(landingKey([{ id: "noHander", count: 1 }, { id: "frontflip", count: 3 }])).toBe("frontflip:3+noHander:1");
  });
});

describe("RunStats", () => {
  it("starts in the given biome and mode with nothing recorded", () => {
    const stats = createRunStats("tokyo", "multiplayer");
    expect(stats.biomes).toEqual(["tokyo"]);
    expect(stats.mode).toBe("multiplayer");
    expect(stats.tricks).toEqual({});
    expect(stats.ranked).toBe(true);
  });

  it("resets on runStart, taking ranked, the current biome and the mode", () => {
    const dirty = run([landed([BACKFLIP(1)]), { type: "revive" }]);
    const fresh = applyGameEvent(dirty, { type: "runStart", ranked: false }, { biome: "dubai", mode: "multiplayer" });
    expect(fresh).toEqual(createRunStats("dubai", "multiplayer", false));
  });

  it("counts clean and sketchy completions separately, respecting count, with the best count", () => {
    const stats = run([landed([BACKFLIP(2)]), landed([BACKFLIP(1)], { sketchy: true }), landed([BACKFLIP(3)])]);
    expect(stats.tricks.backflip).toEqual({ clean: 5, sketchy: 1, total: 6, bestCount: 3 });
    expect(stats.tricks.superman).toBeUndefined();
  });

  it("tells double and single landings apart", () => {
    const stats = run([landed([BACKFLIP(1)]), landed([BACKFLIP(1)]), landed([BACKFLIP(2)]), landed([BACKFLIP(3)])]);
    expect(stats.landings).toEqual({
      "backflip:1": { clean: 2, sketchy: 0 },
      "backflip:2": { clean: 1, sketchy: 0 },
      "backflip:3": { clean: 1, sketchy: 0 },
    });
  });

  it("tells combinations apart, clean versus sketchy", () => {
    const stats = run([
      landed([SUPERMAN(1), BACKFLIP(1)]),
      landed([SUPERMAN(1), BACKFLIP(1)], { sketchy: true }),
      landed([SUPERMAN(1), BACKFLIP(2)]),
    ]);
    expect(stats.landings).toEqual({
      "backflip:1+superman:1": { clean: 1, sketchy: 1 },
      "backflip:2+superman:1": { clean: 1, sketchy: 0 },
    });
  });

  it("tracks the best combo multiplier, link count and finished chain total", () => {
    const stats = run([
      { type: "comboChanged", links: 2, multiplier: 1.5 },
      { type: "comboChanged", links: 5, multiplier: 3 },
      { type: "comboEnded", links: 5, multiplier: 3, total: 640, reason: "expired" },
      { type: "comboChanged", links: 2, multiplier: 1.5 },
      { type: "comboEnded", links: 2, multiplier: 1.5, total: 200, reason: "crash" },
    ]);
    expect(stats.bestComboMultiplier).toBe(3);
    expect(stats.bestComboLinks).toBe(5);
    expect(stats.bestComboPoints).toBe(640);
  });

  it("tracks the biggest single air-trick landing", () => {
    const stats = run([landed([BACKFLIP(1)], { points: 300 }), landed([SUPERMAN(1)], { points: 120 })]);
    expect(stats.bestLandingPoints).toBe(300);
  });

  it("keeps grinds out of tricks, landings and bestLandingPoints, but in the combo stats", () => {
    const stats = run([
      landed([{ id: "grind", count: 1 }], { points: 900, multiplier: 2 }),
      { type: "grindEnded", obstacle: ObstacleType.BUS_STOP, points: 900 },
      { type: "grindEnded", obstacle: ObstacleType.BUS_STOP, points: 60 },
      { type: "grindEnded", obstacle: ObstacleType.SHIPPING_CONTAINER, points: 70 },
    ]);
    expect(stats.tricks).toEqual({});
    expect(stats.landings).toEqual({});
    expect(stats.bestLandingPoints).toBe(0);
    expect(stats.bestComboMultiplier).toBe(2);
    expect(stats.grinds).toEqual({ total: 3, byObstacle: { BUS_STOP: 2, SHIPPING_CONTAINER: 1 } });
  });

  it("counts big airs", () => {
    expect(run([{ type: "bigAir" }, { type: "bigAir" }]).bigAirs).toBe(2);
  });

  it("lists biomes in order and ignores a repeated announcement", () => {
    const stats = run([
      { type: "biomeChanged", biome: "dubai" },
      { type: "biomeChanged", biome: "dubai" },
      { type: "biomeChanged", biome: "austria" },
    ]);
    expect(stats.biomes).toEqual(["suburban", "dubai", "austria"]);
  });

  it("counts crashes by variant", () => {
    const stats = run([{ type: "crash", variant: "classic" }, { type: "crash", variant: "faceplant" }, { type: "crash", variant: "classic" }]);
    expect(stats.crashes).toEqual({ total: 3, byVariant: { classic: 2, faceplant: 1 } });
  });

  it("counts revives without resetting the run", () => {
    const before = run([landed([BACKFLIP(1)]), { type: "crash", variant: "classic" }]);
    const after = applyGameEvent(before, { type: "revive" }, CTX);
    expect(after.revives).toBe(1);
    expect(after.tricks.backflip?.total).toBe(1);
    expect(after.crashes.total).toBe(1);
  });

  it("unranks a run mid-way and keeps everything else", () => {
    const before = run([landed([BACKFLIP(1)])]);
    const after = markUnranked(before);
    expect(after.ranked).toBe(false);
    expect({ ...after, ranked: true }).toEqual(before);
    expect(markUnranked(after)).toBe(after);
    // a later event keeps it unranked; only a new runStart can rank again
    expect(applyGameEvent(after, { type: "revive" }, CTX).ranked).toBe(false);
    expect(applyGameEvent(after, { type: "runStart", ranked: true }, CTX).ranked).toBe(true);
  });

  it("ignores event types it does not know", () => {
    const stats = createRunStats("suburban");
    const unknown = { type: "somethingNew", value: 1 } as unknown as GameEvent;
    expect(applyGameEvent(stats, unknown, CTX)).toBe(stats);
  });

  it("does not mutate the previous stats", () => {
    const stats = createRunStats("suburban");
    const frozen = JSON.stringify(stats);
    applyGameEvent(stats, landed([BACKFLIP(1)]), CTX);
    applyGameEvent(stats, { type: "crash", variant: "classic" }, CTX);
    markUnranked(stats);
    expect(JSON.stringify(stats)).toBe(frozen);
  });

  it("survives a realistic run and round-trips through JSON", () => {
    const stats = run([
      { type: "runStart", ranked: true },
      landed([BACKFLIP(1)]),
      { type: "comboChanged", links: 1, multiplier: 1 },
      landed([SUPERMAN(1), { id: "frontflip", count: 1 }], { points: 450, multiplier: 1.5 }),
      { type: "comboChanged", links: 2, multiplier: 1.5 },
      landed([{ id: "grind", count: 1 }], { points: 80, multiplier: 2 }),
      { type: "grindEnded", obstacle: ObstacleType.BUS_STOP, points: 80 },
      { type: "comboChanged", links: 3, multiplier: 2 },
      { type: "comboEnded", links: 3, multiplier: 2, total: 700, reason: "expired" },
      { type: "bigAir" },
      { type: "biomeChanged", biome: "dubai" },
      { type: "crash", variant: "carBonk" },
      { type: "revive" },
      landed([{ id: "noHander", count: 1 }], { sketchy: true }),
    ]);
    expect(stats.tricks).toEqual({
      backflip: { clean: 1, sketchy: 0, total: 1, bestCount: 1 },
      superman: { clean: 1, sketchy: 0, total: 1, bestCount: 1 },
      frontflip: { clean: 1, sketchy: 0, total: 1, bestCount: 1 },
      noHander: { clean: 0, sketchy: 1, total: 1, bestCount: 1 },
    });
    expect(stats.landings["frontflip:1+superman:1"]).toEqual({ clean: 1, sketchy: 0 });
    expect(stats.bestComboPoints).toBe(700);
    expect(stats.bestLandingPoints).toBe(450);
    expect(stats.biomes).toEqual(["suburban", "dubai"]);
    expect(stats.crashes.byVariant).toEqual({ carBonk: 1 });
    expect(JSON.parse(JSON.stringify(stats))).toEqual(stats);
  });
});
