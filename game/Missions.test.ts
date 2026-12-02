import { describe, expect, it } from "vitest";
import {
  ACTIVE_MISSION_COUNT, MISSION_POOL, MISSION_TITLE_MAX, MISSIONS_STORAGE_KEY, completeRun, createInitialMissions,
  getMission, loadMissions, progressFor, saveMissions,
  type MissionDefinition, type MissionsState, type MissionSlots,
} from "./Missions";
import type { GameEvent, TrickPart } from "./events";
import type { BiomeId } from "./environments/types";
import { applyGameEvent, createRunStats, markUnranked, type RunContext, type RunStats } from "./RunStats";
import { ObstacleType } from "./types";

// ── Helpers ──

/** Small seeded generator (mulberry32), so every test is reproducible. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CONTEXT: RunContext = { biome: "suburban", mode: "single" };

/** Folds real game events (the shapes the engine emits) into fresh stats. */
function run(events: readonly GameEvent[], ranked = true): RunStats {
  let stats = createRunStats("suburban", "single", ranked);
  for (const event of events) stats = applyGameEvent(stats, event, CONTEXT);
  return stats;
}

function landed(tricks: TrickPart[], opts: { sketchy?: boolean; multiplier?: number } = {}): GameEvent {
  return { type: "trickLanded", label: "x", tricks, points: 100, sketchy: opts.sketchy ?? false, big: false, multiplier: opts.multiplier ?? 1 };
}

function repeat(event: GameEvent, times: number): GameEvent[] {
  return Array.from({ length: times }, () => event);
}

function grind(obstacle: ObstacleType): GameEvent[] {
  return [landed([{ id: "grind", count: 1 }]), { type: "comboChanged", links: 1, multiplier: 1 }, { type: "grindEnded", obstacle, points: 40 }];
}

function reached(biome: BiomeId): GameEvent {
  return { type: "biomeChanged", biome };
}

const flip = (id: "backflip" | "frontflip", count = 1): TrickPart[] => [{ id, count }];

/** A run that completes each mission through real events (score-based ones come with a score). */
const PROOFS: Record<string, { events: GameEvent[]; score?: number }> = {
  "backflip-1": { events: [landed(flip("backflip"))] },
  "frontflip-1": { events: [landed(flip("frontflip"))] },
  "superman-1": { events: [landed([{ id: "superman", count: 1 }])] },
  "no-hander-1": { events: [landed([{ id: "noHander", count: 1 }])] },
  "landings-10": { events: repeat(landed(flip("backflip")), 10) },
  "big-air-1": { events: [{ type: "bigAir" }] },
  "combo-links-2": { events: [{ type: "comboChanged", links: 1, multiplier: 1 }, { type: "comboChanged", links: 2, multiplier: 1.5 }] },
  "score-300": { events: [], score: 300 },
  "reach-dubai": { events: [reached("dubai")] },
  "double-flip": { events: [landed(flip("frontflip", 2))] },
  "superman-backflip": { events: [landed([{ id: "superman", count: 1 }, { id: "backflip", count: 1 }])] },
  "no-hander-frontflip": { events: [landed([{ id: "noHander", count: 1 }, { id: "frontflip", count: 1 }])] },
  "combo-x3": { events: [{ type: "comboChanged", links: 5, multiplier: 3 }] },
  "grind-2": { events: [...grind(ObstacleType.BUS_STOP), ...grind(ObstacleType.SHIPPING_CONTAINER)] },
  "grind-bus-stop": { events: grind(ObstacleType.BUS_STOP) },
  "grind-container": { events: grind(ObstacleType.CONTAINER_WITH_RAMP) },
  "clean-5": { events: repeat(landed(flip("backflip")), 5) },
  "rescue-1": { events: [{ type: "crash", variant: "classic" }, { type: "revive" }] },
  "score-500": { events: [], score: 500 },
  "landings-25": { events: repeat(landed(flip("backflip")), 25) },
  "triple-flip": { events: [landed(flip("backflip", 3))] },
  "combo-x4": { events: [{ type: "comboChanged", links: 7, multiplier: 4 }] },
  "combo-links-8": { events: [{ type: "comboChanged", links: 8, multiplier: 4 }] },
  "grind-chocolate": { events: grind(ObstacleType.DUBAI_CHOCOLATE) },
  "grind-total-10": { events: Array.from({ length: 10 }, () => grind(ObstacleType.BUS_STOP)).flat() },
  "reach-austria": { events: [reached("dubai"), reached("austria")] },
  "reach-tokyo": { events: [reached("dubai"), reached("austria"), reached("tokyo")] },
  "score-1000": { events: [], score: 1000 },
};

function state(ids: [string, string, string], completedIds: string[] = [], progress: [number, number, number] = [0, 0, 0], completedCount = completedIds.length): MissionsState {
  return {
    version: 1,
    active: ids.map((id, i) => ({ id, progress: progress[i] })) as unknown as MissionSlots,
    completedIds,
    completedCount,
  };
}

function ids(s: MissionsState): string[] {
  return s.active.map((slot) => slot.id);
}

/** Map-backed storage with optional failures. */
function fakeStorage(initial?: string, opts: { failGet?: boolean; failSet?: boolean } = {}) {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(MISSIONS_STORAGE_KEY, initial);
  return {
    map,
    getItem: (key: string) => {
      if (opts.failGet) throw new Error("denied");
      return map.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (opts.failSet) throw new Error("quota");
      map.set(key, value);
    },
  };
}

// ── The pool ──

describe("mission pool", () => {
  it("has about 25-30 missions with unique ids and short titles", () => {
    expect(MISSION_POOL.length).toBeGreaterThanOrEqual(25);
    expect(new Set(MISSION_POOL.map((m) => m.id)).size).toBe(MISSION_POOL.length);
    for (const m of MISSION_POOL) expect(m.title.length).toBeLessThanOrEqual(MISSION_TITLE_MAX);
  });

  it("has every tier and scope, with positive targets", () => {
    for (const tier of ["easy", "medium", "hard"] as const) expect(MISSION_POOL.some((m) => m.tier === tier)).toBe(true);
    expect(MISSION_POOL.some((m) => m.scope === "total")).toBe(true);
    for (const m of MISSION_POOL) expect(m.target).toBeGreaterThan(0);
  });

  it("has a hand-built proof for exactly the missions in the pool", () => {
    expect(Object.keys(PROOFS).sort()).toEqual(MISSION_POOL.map((m) => m.id).sort());
  });

  describe.each(MISSION_POOL.map((m) => [m.id, m] as [string, MissionDefinition]))("%s", (id, mission) => {
    const slotState = state([id, "no-hander-1", "big-air-1"]);
    // The other two slots are filler; only slot 0 is asserted on

    it("completes from the proof run", () => {
      const proof = PROOFS[id];
      const stats = run(proof.events);
      expect(progressFor(slotState, stats, proof.score ?? 0)[0]).toBe(mission.target);
      const result = completeRun(slotState, stats, proof.score ?? 0, seeded(1));
      expect(result.completed.map((m) => m.id)).toContain(id);
    });

    it("is not completed by an empty run", () => {
      const stats = run([]);
      expect(progressFor(slotState, stats, 0)[0]).toBe(0);
      expect(completeRun(slotState, stats, 0, seeded(1)).completed.map((m) => m.id)).not.toContain(id);
    });

    it("stays completed on the final stats after a crash", () => {
      const proof = PROOFS[id];
      const stats = run([...proof.events, { type: "crash", variant: "classic" }]);
      expect(completeRun(slotState, stats, proof.score ?? 0, seeded(1)).completed.map((m) => m.id)).toContain(id);
    });
  });

  it("matches landing keys to the stats keys", () => {
    const stats = run([landed([{ id: "backflip", count: 1 }, { id: "superman", count: 1 }])]);
    expect(Object.keys(stats.landings)).toEqual(["backflip:1+superman:1"]);
  });

  it("counts sketchy landings as landed but not as clean", () => {
    const stats = run(repeat(landed(flip("backflip"), { sketchy: true }), 5));
    const s = state(["clean-5", "backflip-1", "landings-10"]);
    expect(progressFor(s, stats)).toEqual([0, 1, 5]);
  });

  it("does not count a plain double flip as a single-flip landing key", () => {
    const stats = run([landed([{ id: "superman", count: 1 }, { id: "backflip", count: 2 }])]);
    expect(progressFor(state(["superman-backflip", "double-flip", "big-air-1"]), stats).slice(0, 2)).toEqual([0, 2]);
  });
});

// ── Progress ──

describe("progressFor", () => {
  it("clamps to the target", () => {
    const stats = run(repeat(landed(flip("backflip")), 40));
    expect(progressFor(state(["landings-10", "landings-25", "backflip-1"]), stats)).toEqual([10, 25, 1]);
  });

  it("shows run-scope missions as this run's value and total-scope as banked plus this run", () => {
    const stats = run([...repeat(landed(flip("backflip")), 4), { type: "bigAir" }]);
    const s = state(["landings-10", "big-air-1", "backflip-1"], [], [3, 0, 0]);
    expect(progressFor(s, stats)).toEqual([7, 1, 1]);
  });

  it("reports banked progress only for unranked and multiplayer runs", () => {
    const events = repeat(landed(flip("backflip")), 4);
    const s = state(["landings-10", "backflip-1", "score-300"], [], [3, 0, 0]);
    expect(progressFor(s, run(events, false), 999)).toEqual([3, 0, 0]);
    const multi = applyGameEvent(createRunStats("suburban", "multiplayer"), landed(flip("backflip")), CONTEXT);
    expect(progressFor(s, multi, 999)).toEqual([3, 0, 0]);
    expect(progressFor(s, markUnranked(run(events)), 999)).toEqual([3, 0, 0]);
  });

  it("reads the score argument for score missions and defaults it to 0", () => {
    const s = state(["score-300", "score-500", "score-1000"]);
    expect(progressFor(s, run([]), 400)).toEqual([300, 400, 400]);
    expect(progressFor(s, run([]))).toEqual([0, 0, 0]);
  });

  it("never lets progress go down as the run goes on", () => {
    const s = state(["landings-10", "combo-x3", "grind-2"]);
    let stats = createRunStats("suburban");
    let last = [0, 0, 0];
    const events = [landed(flip("backflip")), ...grind(ObstacleType.BUS_STOP), { type: "comboChanged", links: 5, multiplier: 3 } as GameEvent, { type: "crash", variant: "classic" } as GameEvent, { type: "revive" } as GameEvent];
    for (const event of events) {
      stats = applyGameEvent(stats, event, CONTEXT);
      const now = progressFor(s, stats);
      now.forEach((value, i) => expect(value).toBeGreaterThanOrEqual(last[i]));
      last = [...now];
    }
  });

  it("treats a removed mission as zero progress", () => {
    const s = state(["gone", "backflip-1", "big-air-1"]);
    expect(progressFor(s, run([landed(flip("backflip"))]))).toEqual([0, 1, 0]);
  });
});

// ── Initial missions ──

describe("createInitialMissions", () => {
  it("gives three distinct easy missions from different mechanics, for any seed", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = createInitialMissions(seeded(seed));
      expect(s.active).toHaveLength(ACTIVE_MISSION_COUNT);
      const missions = s.active.map((slot) => getMission(slot.id) as MissionDefinition);
      expect(new Set(missions.map((m) => m.id)).size).toBe(3);
      expect(new Set(missions.map((m) => m.group)).size).toBe(3);
      for (const m of missions) expect(m.tier).toBe("easy");
      expect(s.completedIds).toEqual([]);
      expect(s.completedCount).toBe(0);
      expect(s.active.every((slot) => slot.progress === 0)).toBe(true);
    }
  });

  it("is deterministic for the same rng sequence and varies with the seed", () => {
    expect(createInitialMissions(seeded(7))).toEqual(createInitialMissions(seeded(7)));
    const variants = new Set(Array.from({ length: 30 }, (_, i) => ids(createInitialMissions(seeded(i + 1))).join()));
    expect(variants.size).toBeGreaterThan(5);
  });

  it("survives an rng that returns exactly 1 or 0", () => {
    expect(createInitialMissions(() => 0.9999999).active).toHaveLength(3);
    expect(createInitialMissions(() => 0).active).toHaveLength(3);
  });
});

// ── Completing runs ──

describe("completeRun", () => {
  it("returns the same state and nothing completed for unranked and multiplayer runs", () => {
    const s = state(["backflip-1", "big-air-1", "landings-10"]);
    const events = [landed(flip("backflip")), { type: "bigAir" } as GameEvent, ...repeat(landed(flip("backflip")), 12)];
    const unranked = completeRun(s, run(events, false), 5000, seeded(1));
    expect(unranked.state).toBe(s);
    expect(unranked.completed).toEqual([]);
    const multi = events.reduce((acc, e) => applyGameEvent(acc, e, CONTEXT), createRunStats("suburban", "multiplayer"));
    const multiResult = completeRun(s, multi, 5000, seeded(1));
    expect(multiResult.state).toBe(s);
    expect(multiResult.completed).toEqual([]);
    expect(completeRun(s, markUnranked(run(events)), 5000, seeded(1)).state).toBe(s);
  });

  it("leaves an unfinished state as is (run missions reset, nothing completed)", () => {
    const s = state(["backflip-1", "big-air-1", "combo-x3"]);
    const result = completeRun(s, run([]), 0, seeded(1));
    expect(result.completed).toEqual([]);
    expect(result.state).toEqual(s);
  });

  it("run scope does not carry over between runs", () => {
    const s = state(["grind-2", "backflip-1", "big-air-1"]);
    const afterFirst = completeRun(s, run(grind(ObstacleType.BUS_STOP)), 0, seeded(1));
    expect(afterFirst.completed).toEqual([]);
    expect(afterFirst.state.active[0]).toEqual({ id: "grind-2", progress: 0 });
    const afterSecond = completeRun(afterFirst.state, run(grind(ObstacleType.BUS_STOP)), 0, seeded(1));
    expect(afterSecond.completed).toEqual([]);
  });

  it("total scope accumulates across runs until the target is reached", () => {
    let s = state(["landings-10", "combo-x3", "big-air-1"]);
    const batch = run(repeat(landed(flip("backflip")), 4));
    s = completeRun(s, batch, 0, seeded(1)).state;
    expect(s.active[0].progress).toBe(4);
    s = completeRun(s, batch, 0, seeded(1)).state;
    expect(s.active[0].progress).toBe(8);
    const result = completeRun(s, batch, 0, seeded(1));
    expect(result.completed.map((m) => m.id)).toEqual(["landings-10"]);
    expect(result.state.active.map((slot) => slot.id)).not.toContain("landings-10");
    expect(result.state.completedIds).toEqual(["landings-10"]);
    expect(result.state.completedCount).toBe(1);
  });

  it("refills completed slots with fresh, non-duplicate missions of different mechanics where possible", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = state(["backflip-1", "big-air-1", "combo-links-2"]);
      const stats = run([landed(flip("backflip")), { type: "bigAir" }, { type: "comboChanged", links: 2, multiplier: 1.5 }]);
      const result = completeRun(s, stats, 0, seeded(seed));
      expect(result.completed.map((m) => m.id)).toEqual(["backflip-1", "big-air-1", "combo-links-2"]);
      const next = ids(result.state);
      expect(new Set(next).size).toBe(3);
      for (const id of next) expect(["backflip-1", "big-air-1", "combo-links-2"]).not.toContain(id);
      const groups = next.map((id) => (getMission(id) as MissionDefinition).group);
      expect(new Set(groups).size).toBe(3);
      expect(result.state.completedCount).toBe(3);
      expect(result.state.completedIds).toEqual(["backflip-1", "big-air-1", "combo-links-2"]);
    }
  });

  it("keeps an uncompleted slot in place and avoids its mechanic in the replacement", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = state(["backflip-1", "superman-1", "big-air-1"]);
      const result = completeRun(s, run([landed(flip("backflip"))]), 0, seeded(seed));
      expect(result.state.active[1].id).toBe("superman-1");
      expect(result.state.active[2].id).toBe("big-air-1");
      const group = (getMission(result.state.active[0].id) as MissionDefinition).group;
      expect(["pose", "bigAir"]).not.toContain(group);
    }
  });

  it("completes several missions in one run and reports them in slot order", () => {
    const s = state(["big-air-1", "backflip-1", "score-300"]);
    const result = completeRun(s, run([landed(flip("backflip")), { type: "bigAir" }]), 450, seeded(3));
    expect(result.completed.map((m) => m.id)).toEqual(["big-air-1", "backflip-1", "score-300"]);
  });

  it("ramps difficulty with the number of completed missions", () => {
    const tierShare = (completedCount: number) => {
      const counts = { easy: 0, medium: 0, hard: 0 };
      const rng = seeded(99);
      for (let i = 0; i < 400; i++) {
        const s = state(["backflip-1", "superman-1", "big-air-1"], [], [0, 0, 0], completedCount);
        const stats = run([landed(flip("backflip"))]);
        const result = completeRun(s, stats, 0, rng);
        counts[(getMission(result.state.active[0].id) as MissionDefinition).tier]++;
      }
      return counts;
    };
    const early = tierShare(0);
    const mid = tierShare(5);
    const late = tierShare(30);
    expect(early.hard).toBe(0);
    expect(early.easy).toBeGreaterThan(early.medium);
    expect(mid.medium).toBeGreaterThan(mid.easy);
    expect(late.easy).toBe(0);
    expect(late.hard).toBeGreaterThan(late.medium);
  });

  it("does not offer completed missions again until the pool is exhausted, then recycles", () => {
    const everyOther = MISSION_POOL.map((m) => m.id);
    const active: [string, string, string] = ["backflip-1", "superman-1", "big-air-1"];
    const completed = everyOther.filter((id) => !active.includes(id));
    // Everything except the active three is already completed: the next refill must recycle
    const s = state(active, completed, [0, 0, 0], completed.length);
    const result = completeRun(s, run([landed(flip("backflip"))]), 0, seeded(5));
    expect(result.completed.map((m) => m.id)).toEqual(["backflip-1"]);
    const replacement = result.state.active[0].id;
    expect(replacement).not.toBe("backflip-1");
    expect(["superman-1", "big-air-1"]).not.toContain(replacement);
    // Recycled: the old completed list is gone, and the lifetime count keeps growing
    expect(result.state.completedIds).toEqual([]);
    expect(result.state.completedCount).toBe(completed.length + 1);
  });

  it("never offers an already completed mission while unseen ones remain", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const completed = MISSION_POOL.filter((m) => m.tier === "easy" && m.id !== "backflip-1").map((m) => m.id);
      const s = state(["backflip-1", "double-flip", "combo-x3"], completed);
      const result = completeRun(s, run([landed(flip("backflip"))]), 0, seeded(seed));
      expect(completed).not.toContain(result.state.active[0].id);
    }
  });

  it("is deterministic: the same rng sequence gives the same result", () => {
    const s = state(["backflip-1", "big-air-1", "combo-links-2"]);
    const stats = run([landed(flip("backflip")), { type: "bigAir" }]);
    expect(completeRun(s, stats, 10, seeded(42))).toEqual(completeRun(s, stats, 10, seeded(42)));
  });

  it("does not mutate its inputs", () => {
    const s = state(["backflip-1", "big-air-1", "landings-10"]);
    const snapshot = JSON.stringify(s);
    completeRun(s, run([landed(flip("backflip"))]), 0, seeded(1));
    expect(JSON.stringify(s)).toBe(snapshot);
  });

  it("plays many rounds without ever duplicating or breaking the invariants", () => {
    const rng = seeded(2024);
    let s = createInitialMissions(rng);
    for (let round = 0; round < 300; round++) {
      // Every run completes whatever is active
      const stats = run(MISSION_POOL.flatMap((m) => PROOFS[m.id].events));
      s = completeRun(s, stats, 5000, rng).state;
      expect(new Set(ids(s)).size).toBe(3);
      for (const slot of s.active) expect(getMission(slot.id)).toBeDefined();
      expect(new Set(s.completedIds).size).toBe(s.completedIds.length);
      expect(s.completedCount).toBe((round + 1) * 3);
    }
  });
});

// ── Persistence ──

describe("persistence", () => {
  it("round-trips a state", () => {
    const storage = fakeStorage();
    const s = state(["landings-10", "combo-x3", "big-air-1"], ["backflip-1"], [6, 0, 0], 4);
    expect(saveMissions(storage, s)).toEqual({ ok: true });
    const loaded = loadMissions(storage, seeded(1));
    expect(loaded.state).toEqual(s);
    expect(loaded.issues).toEqual([]);
  });

  it("starts fresh without issues when nothing is stored", () => {
    const loaded = loadMissions(fakeStorage(), seeded(1));
    expect(loaded.state).toEqual(createInitialMissions(seeded(1)));
    expect(loaded.issues).toEqual([]);
  });

  it("recovers from corrupt JSON and reports it", () => {
    const loaded = loadMissions(fakeStorage("{not json"), seeded(1));
    expect(loaded.state.active).toHaveLength(3);
    expect(loaded.issues.map((i) => i.code)).toEqual(["corrupt-json"]);
  });

  it("recovers from JSON that is not an object", () => {
    for (const raw of ["null", "42", "[]", "\"x\""]) {
      const loaded = loadMissions(fakeStorage(raw), seeded(1));
      expect(loaded.state.active).toHaveLength(3);
      expect(loaded.issues.map((i) => i.code)).toEqual(["not-an-object"]);
    }
  });

  it("recovers from storage that throws on read, and reports it", () => {
    const loaded = loadMissions(fakeStorage(undefined, { failGet: true }), seeded(1));
    expect(loaded.state.active).toHaveLength(3);
    expect(loaded.issues).toEqual([{ code: "storage-unreadable", detail: "denied" }]);
  });

  it("reports a failed save instead of throwing or hiding it", () => {
    const result = saveMissions(fakeStorage(undefined, { failSet: true }), createInitialMissions(seeded(1)));
    expect(result.ok).toBe(false);
    expect(result.ok === false && (result.error as Error).message).toBe("quota");
  });

  it("keeps completed ids but rebuilds slots for an unknown version", () => {
    const raw = JSON.stringify({ version: 99, active: [{ id: "x" }], completedIds: ["backflip-1", "superman-1"], completedCount: 7 });
    const loaded = loadMissions(fakeStorage(raw), seeded(1));
    expect(loaded.issues.map((i) => i.code)).toContain("unknown-version");
    expect(loaded.state.completedIds).toEqual(["backflip-1", "superman-1"]);
    expect(loaded.state.completedCount).toBe(7);
    expect(new Set(ids(loaded.state)).size).toBe(3);
  });

  it("replaces only the slot whose mission was removed, keeping the rest", () => {
    const raw = JSON.stringify({
      version: 1,
      active: [{ id: "landings-10", progress: 6 }, { id: "removed-mission", progress: 2 }, { id: "big-air-1", progress: 0 }],
      completedIds: ["backflip-1", "removed-old"],
      completedCount: 2,
    });
    const loaded = loadMissions(fakeStorage(raw), seeded(1));
    expect(loaded.state.active[0]).toEqual({ id: "landings-10", progress: 6 });
    expect(loaded.state.active[2].id).toBe("big-air-1");
    expect(loaded.state.active[1].id).not.toBe("removed-mission");
    expect(new Set(ids(loaded.state)).size).toBe(3);
    expect(loaded.state.completedIds).toEqual(["backflip-1"]);
    expect(loaded.state.completedCount).toBe(2);
    expect(loaded.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["bad-slot", "bad-completed-ids"]));
  });

  it("fills missing slots and truncates extra ones", () => {
    const tooFew = loadMissions(fakeStorage(JSON.stringify({ version: 1, active: [{ id: "landings-25", progress: 3 }], completedIds: [], completedCount: 0 })), seeded(1));
    expect(tooFew.state.active[0]).toEqual({ id: "landings-25", progress: 3 });
    expect(new Set(ids(tooFew.state)).size).toBe(3);
    expect(tooFew.issues.map((i) => i.code)).toContain("bad-slot");

    const slots = ["backflip-1", "superman-1", "big-air-1", "no-hander-1"].map((id) => ({ id, progress: 0 }));
    const tooMany = loadMissions(fakeStorage(JSON.stringify({ version: 1, active: slots, completedIds: [], completedCount: 0 })), seeded(1));
    expect(ids(tooMany.state)).toEqual(["backflip-1", "superman-1", "big-air-1"]);
  });

  it("replaces duplicate slots and a missing active list", () => {
    const dup = loadMissions(fakeStorage(JSON.stringify({ version: 1, active: [{ id: "backflip-1", progress: 0 }, { id: "backflip-1", progress: 0 }, { id: "big-air-1", progress: 0 }], completedIds: [], completedCount: 0 })), seeded(1));
    expect(new Set(ids(dup.state)).size).toBe(3);
    expect(dup.state.active[0].id).toBe("backflip-1");
    const none = loadMissions(fakeStorage(JSON.stringify({ version: 1, completedIds: ["backflip-1"], completedCount: 1 })), seeded(1));
    expect(none.state.completedIds).toEqual(["backflip-1"]);
    expect(none.state.active).toHaveLength(3);
  });

  it("sanitises progress: clamps total, zeroes run, repairs junk", () => {
    const raw = JSON.stringify({
      version: 1,
      active: [{ id: "landings-10", progress: 999 }, { id: "backflip-1", progress: 5 }, { id: "landings-25", progress: "lots" }],
      completedIds: "nope",
      completedCount: -4,
    });
    const loaded = loadMissions(fakeStorage(raw), seeded(1));
    expect(loaded.state.active).toEqual([{ id: "landings-10", progress: 10 }, { id: "backflip-1", progress: 0 }, { id: "landings-25", progress: 0 }]);
    expect(loaded.state.completedIds).toEqual([]);
    expect(loaded.state.completedCount).toBe(0);
  });

  it("is deterministic when repairing", () => {
    const raw = JSON.stringify({ version: 1, active: [], completedIds: [], completedCount: 0 });
    expect(loadMissions(fakeStorage(raw), seeded(5))).toEqual(loadMissions(fakeStorage(raw), seeded(5)));
  });

  it("saves a state that survives a play cycle through storage", () => {
    const storage = fakeStorage();
    const rng = seeded(11);
    let s = loadMissions(storage, rng).state;
    for (let i = 0; i < 20; i++) {
      s = completeRun(s, run(MISSION_POOL.flatMap((m) => PROOFS[m.id].events)), 5000, rng).state;
      saveMissions(storage, s);
      expect(loadMissions(storage, rng)).toEqual({ state: s, issues: [] });
    }
  });
});
