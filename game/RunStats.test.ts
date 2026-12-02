import { describe, expect, it } from "vitest";
import { applyGameEvent, createRunStats, landingKey } from "./RunStats";
import type { RunStats } from "./RunStats";
import type { GameEvent, TrickPart } from "./events";
import type { BiomeId } from "./environments/types";
import { ObstacleType } from "./types";

function run(events: GameEvent[], start: BiomeId = "suburban", stats = createRunStats(start)): RunStats {
  return events.reduce((s, e) => applyGameEvent(s, e, start), stats);
}

function landed(tricks: TrickPart[], over: { sketchy?: boolean; points?: number; multiplier?: number } = {}): GameEvent {
  return { type: "trickLanded", label: "x", tricks, points: over.points ?? 100, sketchy: over.sketchy ?? false, big: false, multiplier: over.multiplier ?? 1 };
}

describe("RunStats", () => {
  it("starts in the given biome with nothing recorded", () => {
    const stats = createRunStats("tokyo");
    expect(stats.biomes).toEqual(["tokyo"]);
    expect(stats.tricks).toEqual({});
    expect(stats.revives).toBe(0);
  });

  it("resets on runStart, takes ranked and the current biome", () => {
    const dirty = run([landed([{ id: "backflip", count: 1 }]), { type: "revive" }]);
    const fresh = applyGameEvent(dirty, { type: "runStart", ranked: false }, "dubai");
    expect(fresh).toEqual(createRunStats("dubai", false));
  });

  it("counts clean and sketchy completions separately, respecting count", () => {
    const stats = run([
      landed([{ id: "backflip", count: 2 }]),
      landed([{ id: "backflip", count: 1 }], { sketchy: true }),
    ]);
    expect(stats.tricks.backflip).toEqual({ clean: 2, sketchy: 1, total: 3 });
    expect(stats.tricks.superman).toBeUndefined();
  });

  it("records trick sets landed in one jump", () => {
    const stats = run([
      landed([{ id: "superman", count: 1 }, { id: "backflip", count: 1 }]),
      landed([{ id: "backflip", count: 1 }]),
      landed([{ id: "backflip", count: 2 }, { id: "superman", count: 1 }]),
    ]);
    expect(stats.landings).toEqual(["backflip+superman", "backflip"]);
    expect(landingKey([{ id: "noHander" }, { id: "frontflip" }])).toBe("frontflip+noHander");
  });

  it("tracks the best combo multiplier and link count", () => {
    const stats = run([
      { type: "comboChanged", links: 2, multiplier: 1.5 },
      { type: "comboChanged", links: 5, multiplier: 3 },
      { type: "comboChanged", links: 2, multiplier: 1.5 },
    ]);
    expect(stats.bestComboMultiplier).toBe(3);
    expect(stats.bestComboLinks).toBe(5);
  });

  it("tracks the biggest single landing", () => {
    const stats = run([landed([{ id: "backflip", count: 1 }], { points: 300 }), landed([{ id: "superman", count: 1 }], { points: 120 })]);
    expect(stats.bestLandingPoints).toBe(300);
  });

  it("counts grinds in total and per obstacle", () => {
    const stats = run([
      { type: "grindEnded", obstacle: ObstacleType.BUS_STOP, points: 50 },
      { type: "grindEnded", obstacle: ObstacleType.BUS_STOP, points: 60 },
      { type: "grindEnded", obstacle: ObstacleType.SHIPPING_CONTAINER, points: 70 },
    ]);
    expect(stats.grinds).toEqual({ total: 3, byObstacle: { BUS_STOP: 2, SHIPPING_CONTAINER: 1 } });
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
    const before = run([landed([{ id: "backflip", count: 1 }]), { type: "crash", variant: "classic" }]);
    const after = applyGameEvent(before, { type: "revive" }, "suburban");
    expect(after.revives).toBe(1);
    expect(after.tricks.backflip?.total).toBe(1);
    expect(after.crashes.total).toBe(1);
  });

  it("ignores event types it does not know", () => {
    const stats = createRunStats("suburban");
    const unknown = { type: "somethingNew", value: 1 } as unknown as GameEvent;
    expect(applyGameEvent(stats, unknown, "suburban")).toBe(stats);
  });

  it("does not mutate the previous stats", () => {
    const stats = createRunStats("suburban");
    const frozen = JSON.stringify(stats);
    applyGameEvent(stats, landed([{ id: "backflip", count: 1 }]), "suburban");
    applyGameEvent(stats, { type: "crash", variant: "classic" }, "suburban");
    expect(JSON.stringify(stats)).toBe(frozen);
  });

  it("survives a realistic run and round-trips through JSON", () => {
    const stats = run([
      { type: "runStart", ranked: true },
      landed([{ id: "backflip", count: 1 }]),
      { type: "comboChanged", links: 1, multiplier: 1 },
      landed([{ id: "superman", count: 1 }, { id: "frontflip", count: 1 }], { points: 450, multiplier: 1.5 }),
      { type: "comboChanged", links: 2, multiplier: 1.5 },
      { type: "comboEnded", links: 2, multiplier: 1.5, total: 600, reason: "expired" },
      landed([{ id: "grind", count: 1 }], { points: 80, multiplier: 1 }),
      { type: "grindEnded", obstacle: ObstacleType.BUS_STOP, points: 80 },
      { type: "biomeChanged", biome: "dubai" },
      { type: "crash", variant: "carBonk" },
      { type: "revive" },
      landed([{ id: "noHander", count: 1 }], { sketchy: true }),
    ]);
    expect(stats.tricks).toEqual({
      backflip: { clean: 1, sketchy: 0, total: 1 },
      superman: { clean: 1, sketchy: 0, total: 1 },
      frontflip: { clean: 1, sketchy: 0, total: 1 },
      grind: { clean: 1, sketchy: 0, total: 1 },
      noHander: { clean: 0, sketchy: 1, total: 1 },
    });
    expect(stats.landings).toContain("frontflip+superman");
    expect(stats.bestComboMultiplier).toBe(1.5);
    expect(stats.biomes).toEqual(["suburban", "dubai"]);
    expect(stats.crashes.byVariant).toEqual({ carBonk: 1 });
    expect(JSON.parse(JSON.stringify(stats))).toEqual(stats);
  });
});
