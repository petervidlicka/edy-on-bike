/**
 * Pure mission operations: choosing missions, live progress and the end-of-run settlement.
 * No DOM, no clock, no storage; randomness is injected as `() => number` (like `Math.random`),
 * so the same rng sequence always gives the same result.
 */
import type { RunStats } from "../RunStats";
import { getMission, measureMission, MISSION_POOL } from "./pool";
import {
  ACTIVE_MISSION_COUNT,
  type MissionDefinition,
  type MissionSlot,
  type MissionSlots,
  type MissionsState,
  type MissionTier,
} from "./types";

/** A source of numbers in [0, 1), e.g. `Math.random` or a seeded generator in tests. */
export type Rng = () => number;

/** Result of settling a finished run. */
export interface RunSettlement {
  /** The state to save. The very same object when the run did not count. */
  readonly state: MissionsState;
  /** Missions completed by this run, in slot order (for the "mission complete" screen). */
  readonly completed: readonly MissionDefinition[];
}

/**
 * Tier odds for a refill, by missions completed so far (`completedCount`): difficulty ramps up
 * as the player proves themselves. Weights need not sum to one.
 * - fewer than 3 completed: 70% easy, 30% medium
 * - 3 to 8: 30% easy, 60% medium, 10% hard
 * - 9 to 17: 10% easy, 50% medium, 40% hard
 * - 18 or more: 40% medium, 60% hard
 */
const TIER_RAMP: readonly { readonly below: number; readonly easy: number; readonly medium: number; readonly hard: number }[] = [
  { below: 3, easy: 0.7, medium: 0.3, hard: 0 },
  { below: 9, easy: 0.3, medium: 0.6, hard: 0.1 },
  { below: 18, easy: 0.1, medium: 0.5, hard: 0.4 },
  { below: Infinity, easy: 0, medium: 0.4, hard: 0.6 },
];

const TIERS: readonly MissionTier[] = ["easy", "medium", "hard"];

/** Clamps an rng draw into a valid index (a misbehaving rng returning 1 must not overflow). */
function pickIndex(rng: Rng, length: number): number {
  return Math.min(length - 1, Math.max(0, Math.floor(rng() * length)));
}

/**
 * Draws the preferred tier for the next mission from the ramp.
 * @param completedCount - Missions completed over the player's lifetime.
 */
export function drawTier(completedCount: number, rng: Rng): MissionTier {
  const row = TIER_RAMP.find((r) => completedCount < r.below) ?? TIER_RAMP[TIER_RAMP.length - 1];
  const roll = rng() * (row.easy + row.medium + row.hard);
  if (roll < row.easy) return "easy";
  if (roll < row.easy + row.medium) return "medium";
  return "hard";
}

/** The other tiers, nearest to `tier` first, for when the preferred one has nothing left. */
function tiersByDistance(tier: MissionTier): readonly MissionTier[] {
  const at = TIERS.indexOf(tier);
  return [...TIERS].sort((a, b) => Math.abs(TIERS.indexOf(a) - at) - Math.abs(TIERS.indexOf(b) - at));
}

/**
 * Picks one mission. Candidates are pool missions not in `exclude`. A different mechanic from
 * `avoidGroups` is preferred, searching the drawn tier first and then the nearest ones; only
 * when every remaining candidate repeats a mechanic is one of those taken (drawn tier first).
 * Returns undefined only when there is no candidate at all.
 */
function pickMission(rng: Rng, tier: MissionTier, exclude: ReadonlySet<string>, avoidGroups: ReadonlySet<string>): MissionDefinition | undefined {
  const candidates = MISSION_POOL.filter((m) => !exclude.has(m.id));
  if (candidates.length === 0) return undefined;
  const order = tiersByDistance(tier);
  for (const t of order) {
    const fresh = candidates.filter((m) => m.tier === t && !avoidGroups.has(m.group));
    if (fresh.length > 0) return fresh[pickIndex(rng, fresh.length)];
  }
  for (const t of order) {
    const any = candidates.filter((m) => m.tier === t);
    if (any.length > 0) return any[pickIndex(rng, any.length)];
  }
  return undefined;
}

function freshSlot(mission: MissionDefinition): MissionSlot {
  return { id: mission.id, progress: 0 };
}

/**
 * Chooses a replacement for one slot, used by the refill and by persistence recovery.
 * Never repeats an active mission, never offers a completed one until every mission was completed
 * (then the pool recycles), and avoids mechanics already active where the pool allows.
 * @param others - The slots that stay as they are.
 * @param completedIds - Missions that are not to be offered (already completed).
 * @param justCompleted - Missions completed in this very settlement; also kept out when recycling.
 * @param completedCount - Lifetime completions, which sets the tier odds (see `TIER_RAMP`).
 * @returns The new slot, and the completed list to carry on with (emptied when the pool recycled).
 */
export function chooseReplacement(
  rng: Rng,
  others: readonly MissionSlot[],
  completedIds: readonly string[],
  justCompleted: readonly string[],
  completedCount: number,
): { readonly slot: MissionSlot; readonly completedIds: readonly string[] } {
  const tier = drawTier(completedCount, rng);
  const active = new Set(others.map((s) => s.id));
  const avoidGroups = new Set<string>();
  for (const s of others) {
    const group = getMission(s.id)?.group;
    if (group) avoidGroups.add(group);
  }
  let exclude = new Set([...active, ...completedIds]);
  let carried = completedIds;
  let pick = pickMission(rng, tier, exclude, avoidGroups);
  if (!pick) {
    // Everything has been completed: recycle, but don't hand back what was just completed
    carried = [];
    exclude = new Set([...active, ...justCompleted]);
    pick = pickMission(rng, tier, exclude, avoidGroups) ?? pickMission(rng, tier, active, avoidGroups);
  }
  if (!pick) throw new Error("Mission pool has fewer missions than active slots");
  return { slot: freshSlot(pick), completedIds: carried };
}

/**
 * The starting missions for a new player: three easy ones from different mechanics, so the
 * first goals teach three different things.
 * @example createInitialMissions(Math.random).active.map((s) => s.id)
 */
export function createInitialMissions(rng: Rng): MissionsState {
  const slots: MissionSlot[] = [];
  const avoidGroups = new Set<string>();
  const exclude = new Set<string>();
  while (slots.length < ACTIVE_MISSION_COUNT) {
    const mission = pickMission(rng, "easy", exclude, avoidGroups);
    if (!mission) throw new Error("Mission pool has fewer missions than active slots");
    slots.push(freshSlot(mission));
    exclude.add(mission.id);
    avoidGroups.add(mission.group);
  }
  return { version: 1, active: slots as unknown as MissionSlots, completedIds: [], completedCount: 0 };
}

/** Whether a run counts for missions: not a cheat/debug run and not a multiplayer race. */
function countsForMissions(stats: RunStats): boolean {
  return stats.ranked && stats.mode !== "multiplayer";
}

/** Progress of one slot, clamped to its target (0 for an id that no longer exists). */
function slotProgress(slot: MissionSlot, stats: RunStats, score: number, counts: boolean): number {
  const mission = getMission(slot.id);
  if (!mission) return 0;
  const banked = mission.scope === "total" ? slot.progress : 0;
  const run = counts ? measureMission(mission.measure, stats, score) : 0;
  return Math.min(mission.target, banked + run);
}

/**
 * Live progress of each active mission given the run so far, for the HUD, the pause menu and
 * the mid-run "mission complete" toast. `"run"` missions show this run's value, `"total"` ones
 * banked progress plus this run's. A run that doesn't count (unranked, multiplayer) shows
 * banked progress only. Cheap enough to call on every game event.
 * @param state - The saved missions.
 * @param stats - The current run's stats.
 * @param score - The current run's score; only score missions read it.
 * @returns One number per active slot, in slot order, clamped to the mission's target.
 */
export function progressFor(state: MissionsState, stats: RunStats, score = 0): readonly number[] {
  const counts = countsForMissions(stats);
  const [a, b, c] = state.active;
  return [slotProgress(a, stats, score, counts), slotProgress(b, stats, score, counts), slotProgress(c, stats, score, counts)];
}

/**
 * Settles a finished run (call once, when it ends). Banks `"total"` progress, completes the
 * missions whose target was reached and refills each of those slots (see `chooseReplacement`).
 * Stats only grow during a run, so a mission reached mid-run is still reached at the end, even
 * if the run ends in a crash. A run that doesn't count (unranked, multiplayer) changes nothing.
 * @param state - The saved missions.
 * @param stats - The finished run's stats.
 * @param score - The finished run's final score.
 * @param rng - Randomness for the refills.
 */
export function completeRun(state: MissionsState, stats: RunStats, score: number, rng: Rng): RunSettlement {
  if (!countsForMissions(stats)) return { state, completed: [] };

  const completed: MissionDefinition[] = [];
  const justCompleted: string[] = [];
  const done: boolean[] = [];
  const settled = state.active.map((slot): MissionSlot => {
    const mission = getMission(slot.id);
    const progress = mission ? slotProgress(slot, stats, score, true) : 0;
    done.push(mission !== undefined && progress >= mission.target);
    if (!mission) return slot;
    if (progress >= mission.target) {
      completed.push(mission);
      justCompleted.push(mission.id);
      return slot;
    }
    return { id: slot.id, progress: mission.scope === "total" ? progress : 0 };
  });

  let completedIds = [...state.completedIds, ...justCompleted.filter((id) => !state.completedIds.includes(id))];
  const completedCount = state.completedCount + justCompleted.length;
  // Refill the finished slots one after the other, so each sees the missions picked before it
  const active = [...settled];
  for (let i = 0; i < active.length; i++) {
    if (!done[i]) continue;
    const others = active.filter((_, j) => j !== i);
    const next = chooseReplacement(rng, others, completedIds, justCompleted, completedCount);
    completedIds = [...next.completedIds];
    active[i] = next.slot;
  }
  return {
    state: { version: 1, active: active as unknown as MissionSlots, completedIds, completedCount },
    completed,
  };
}
