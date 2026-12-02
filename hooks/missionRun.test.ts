import { describe, expect, it } from "vitest";
import { createInitialMissions, getMission, type MissionsState } from "@/game/Missions";
import { toSlots } from "@/game/missions/logic";
import { applyGameEvent, createRunStats, type RunContext, type RunStats } from "@/game/RunStats";
import type { GameEvent } from "@/game/events";
import { buildRows, createRunId, findNewlyCompleted, sameProgress, settleRun } from "./missionRun";

/** Deterministic rng; the tests never depend on which missions it picks, only on the rules. */
const rng = () => 0.37;
const CONTEXT: RunContext = { biome: "suburban", mode: "single" };

function runWith(events: readonly GameEvent[], ranked = true): RunStats {
  let stats = createRunStats("suburban", "single", ranked);
  for (const event of events) stats = applyGameEvent(stats, event, CONTEXT);
  return stats;
}

const bigAir: GameEvent = { type: "bigAir" };

/** A state whose three slots are known missions, so the test controls what completes. */
function stateWith(ids: readonly string[]): MissionsState {
  return { ...createInitialMissions(rng), active: toSlots(ids.map((id) => ({ id, progress: 0 }))) };
}

const STATE = stateWith(["big-air-1", "backflip-1", "score-300"]);

describe("buildRows", () => {
  it("clamps progress to the target and marks finished rows done", () => {
    const rows = buildRows(STATE, [5, 0, 120]);
    expect(rows.map((r) => [r.slot, r.progress, r.done])).toEqual([[0, 1, true], [1, 0, false], [2, 120, false]]);
  });

  it("shows no progress without any", () => {
    expect(buildRows(STATE, []).every((r) => r.progress === 0)).toBe(true);
  });
});

describe("sameProgress", () => {
  it("is false without a previous value and true only for equal lists", () => {
    expect(sameProgress(null, [0, 0, 0])).toBe(false);
    expect(sameProgress([0, 1, 0], [0, 1, 0])).toBe(true);
    expect(sameProgress([0, 1, 0], [0, 2, 0])).toBe(false);
  });
});

describe("findNewlyCompleted", () => {
  it("lists reached missions once, skipping those already announced", () => {
    const progress = [1, 0, 300];
    expect(findNewlyCompleted(STATE, progress, new Set()).map((m) => m.id)).toEqual(["big-air-1", "score-300"]);
    expect(findNewlyCompleted(STATE, progress, new Set(["big-air-1"])).map((m) => m.id)).toEqual(["score-300"]);
  });
});

describe("settleRun", () => {
  it("completes reached missions, replaces them and reports the rows", () => {
    const { missions, result } = settleRun(STATE, "run-1", runWith([bigAir]), 120, rng);
    expect(result?.completedCount).toBe(1);
    const first = result?.rows[0];
    expect(first?.done).toBe(true);
    expect(first?.replacedBy).toBe(getMission(missions.active[0].id)?.title);
    expect(missions.active[0].id).not.toBe("big-air-1");
    expect(missions.lastSettledRunId).toBe("run-1");
    expect(result?.rows[1].done).toBe(false);
  });

  it("changes nothing for an unranked run", () => {
    const { missions, result } = settleRun(STATE, "run-2", runWith([bigAir], false), 5000, rng);
    expect(missions).toBe(STATE);
    expect(result).toBeNull();
  });

  it("settles a run only once per run id", () => {
    const first = settleRun(STATE, "run-3", runWith([bigAir]), 10, rng);
    const again = settleRun(first.missions, "run-3", runWith([bigAir]), 10, rng);
    expect(again.missions).toBe(first.missions);
    expect(again.result).toBeNull();
  });

  it("counts the progress of a run that ended early (restart from the pause menu)", () => {
    const { result } = settleRun(STATE, "run-4", runWith([]), 310, rng);
    expect(result?.rows[2].done).toBe(true);
  });
});

describe("createRunId", () => {
  it("never repeats", () => {
    expect(createRunId()).not.toBe(createRunId());
  });
});
