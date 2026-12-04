/**
 * Pure mission operations: choosing missions, live progress, the end-of-run settlement and
 * skipping a mission. No DOM, no clock, no storage; randomness is injected as `() => number`
 * (like `Math.random`), so the same rng sequence always gives the same result.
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
  /** The state to save. The very same object when the run did not count or was already settled. */
  readonly state: MissionsState;
  /** Missions completed by this run, in slot order (for the "mission complete" screen). */
  readonly completed: readonly MissionDefinition[];
  /** Progress of each active slot after settlement (banked for `"total"`, 0 for `"run"` and for fresh picks). */
  readonly progress: readonly number[];
}

/**
 * Tier odds for a refill, by missions completed so far (`completedCount`): difficulty ramps up
 * as the player proves themselves. Weights need not sum to one.
 * - fewer than 3 completed: 70% easy, 30% medium
 * - 3 to 8: 30% easy, 60% medium, 10% hard
 * - 9 to 17: 10% easy, 50% medium, 40% hard
 * - 18 or more: 40% medium, 60% hard
 * On top of this, a refill never makes a third hard mission active at once.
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

/** The allowed tiers, nearest to `tier` first, for when the preferred one has nothing left. */
function tiersByDistance(tier: MissionTier, allowed: readonly MissionTier[]): readonly MissionTier[] {
  const at = TIERS.indexOf(tier);
  return allowed.slice().sort((a, b) => Math.abs(TIERS.indexOf(a) - at) - Math.abs(TIERS.indexOf(b) - at));
}

/**
 * Picks one mission among the pool missions not in `exclude`, within `allowed` tiers. A different
 * mechanic from `avoidGroups` is preferred, searching the drawn tier first and then the nearest
 * ones; only when every remaining candidate repeats a mechanic is one of those taken.
 * Returns undefined only when there is no candidate at all.
 */
function pickMission(
  rng: Rng,
  tier: MissionTier,
  allowed: readonly MissionTier[],
  exclude: ReadonlySet<string>,
  avoidGroups: ReadonlySet<string>,
): MissionDefinition | undefined {
  const candidates = MISSION_POOL.filter((m) => !exclude.has(m.id) && allowed.includes(m.tier));
  if (candidates.length === 0) return undefined;
  const order = tiersByDistance(tier, allowed);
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
 * Builds the fixed-size slot tuple from a list, so no cast is needed anywhere else.
 * @throws If the list does not hold exactly `ACTIVE_MISSION_COUNT` slots.
 */
export function toSlots(slots: readonly MissionSlot[]): MissionSlots {
  const [a, b, c] = slots;
  if (slots.length !== ACTIVE_MISSION_COUNT || !a || !b || !c) throw new Error(`Expected ${ACTIVE_MISSION_COUNT} mission slots`);
  return [a, b, c];
}

/** Everything `chooseReplacement` needs. */
export interface ReplacementRequest {
  readonly rng: Rng;
  /** Slots that stay: their ids are never picked. */
  readonly keep: readonly MissionSlot[];
  /**
   * The slots that count as "active" for the mechanic and hard-cap rules: `keep` minus slots
   * that are being replaced in the same settlement (their old mechanic is going away).
   */
  readonly effective: readonly MissionSlot[];
  /** Completed since the pool last recycled; not offered again until it recycles. */
  readonly completedIds: readonly string[];
  /** Skipped since the pool last recycled; not offered again until it recycles. */
  readonly skippedIds: readonly string[];
  /** Always kept out, even across a recycle (what this settlement completed, or the slot being skipped). */
  readonly keepOut: readonly string[];
  readonly completedCount: number;
  /** Preferred tier; drawn from the ramp when omitted. */
  readonly tier?: MissionTier;
  /** Hardest tier allowed (skipping never raises difficulty). */
  readonly maxTier?: MissionTier;
}

/**
 * Chooses a replacement for one slot, used by the refill, by skipping and by persistence recovery.
 * Never repeats a kept mission, never offers a completed or skipped one until every mission was
 * seen (then the pool recycles and both lists clear), never offers `keepOut` ones, avoids
 * mechanics already active where the pool allows, and never makes a third hard mission active.
 * @returns The new slot and the completed/skipped lists to carry on with (emptied on recycle).
 */
export function chooseReplacement(request: ReplacementRequest): {
  readonly slot: MissionSlot;
  readonly completedIds: readonly string[];
  readonly skippedIds: readonly string[];
} {
  const { rng, keep, effective, keepOut, completedCount } = request;
  const tier = request.tier ?? drawTier(completedCount, rng);

  let allowed = request.maxTier ? TIERS.slice(0, TIERS.indexOf(request.maxTier) + 1) : TIERS;
  const hardActive = effective.filter((s) => getMission(s.id)?.tier === "hard").length;
  if (hardActive >= ACTIVE_MISSION_COUNT - 1) allowed = allowed.filter((t) => t !== "hard");

  const avoidGroups = new Set<string>();
  for (const s of effective) {
    const group = getMission(s.id)?.group;
    if (group) avoidGroups.add(group);
  }
  const kept = keep.map((s) => s.id);

  let pick = pickMission(rng, tier, allowed, new Set([...kept, ...request.completedIds, ...request.skippedIds, ...keepOut]), avoidGroups);
  if (pick) return { slot: freshSlot(pick), completedIds: request.completedIds, skippedIds: request.skippedIds };

  // Everything has been seen: recycle, but still keep out what was just completed or skipped
  pick =
    pickMission(rng, tier, allowed, new Set([...kept, ...keepOut]), avoidGroups) ??
    pickMission(rng, tier, allowed, new Set(kept), avoidGroups) ??
    pickMission(rng, tier, TIERS, new Set(kept), avoidGroups);
  if (!pick) throw new Error("Mission pool has fewer missions than active slots");
  return { slot: freshSlot(pick), completedIds: [], skippedIds: [] };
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
    const mission = pickMission(rng, "easy", TIERS, exclude, avoidGroups);
    if (!mission) throw new Error("Mission pool has fewer missions than active slots");
    slots.push(freshSlot(mission));
    exclude.add(mission.id);
    avoidGroups.add(mission.group);
  }
  return { version: 1, active: toSlots(slots), completedIds: [], skippedIds: [], completedCount: 0, lastSettledRunId: null };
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
 *
 * After `completeRun`, call this with the NEW run's stats. Calling it with the finished run's
 * stats on the settled state would count that run twice for `"total"` missions and show freshly
 * drawn `"run"` missions as done; use `RunSettlement.progress` for the settled state instead.
 * @param state - The saved missions.
 * @param stats - The current run's stats.
 * @param score - The current run's score; only score missions read it.
 * @returns One number per active slot, in slot order, clamped to the mission's target.
 */
export function progressFor(state: MissionsState, stats: RunStats, score: number): readonly number[] {
  const counts = countsForMissions(stats);
  const [a, b, c] = state.active;
  return [slotProgress(a, stats, score, counts), slotProgress(b, stats, score, counts), slotProgress(c, stats, score, counts)];
}

/** Banked progress of each slot with no run in play (what a settled state shows). */
function bankedProgress(state: MissionsState): readonly number[] {
  return state.active.map((slot) => {
    const mission = getMission(slot.id);
    return mission && mission.scope === "total" ? Math.min(mission.target, slot.progress) : 0;
  });
}

/**
 * Settles a finished run. Banks `"total"` progress, completes the missions whose target was
 * reached and refills each of those slots (see `chooseReplacement`). Stats only grow during a
 * run, so a mission reached mid-run is still reached at the end, even if the run ends in a
 * crash. A run that doesn't count (unranked, multiplayer) changes nothing.
 *
 * Idempotent per run: a second call with the same `runId` (React strict mode, an effect that
 * runs twice) returns the same state and completes nothing.
 *
 * For the UI: a run also ends when the player restarts from the pause menu, without a game
 * over, so settle there too, with a new `runId` per run.
 * @param state - The saved missions.
 * @param stats - The finished run's stats.
 * @param score - The finished run's final score.
 * @param runId - Unique per run (for example a counter or start timestamp), the idempotency key.
 * @param rng - Randomness for the refills.
 */
export function completeRun(state: MissionsState, stats: RunStats, score: number, runId: string, rng: Rng): RunSettlement {
  if (state.lastSettledRunId === runId || !countsForMissions(stats)) {
    return { state, completed: [], progress: bankedProgress(state) };
  }

  const completed: MissionDefinition[] = [];
  const justCompleted: string[] = [];
  const done: boolean[] = [];
  const settled = state.active.map((slot): MissionSlot => {
    const mission = getMission(slot.id);
    const progress = mission ? slotProgress(slot, stats, score, true) : 0;
    const finished = mission !== undefined && progress >= mission.target;
    done.push(finished);
    if (!mission) return slot;
    if (finished) {
      completed.push(mission);
      justCompleted.push(mission.id);
      return slot;
    }
    return { id: slot.id, progress: mission.scope === "total" ? progress : 0 };
  });

  let completedIds = [...state.completedIds, ...justCompleted.filter((id) => !state.completedIds.includes(id))];
  let skippedIds = state.skippedIds;
  const completedCount = state.completedCount + justCompleted.length;
  // Refill the finished slots one after the other, so each sees the missions picked before it
  const active = [...settled];
  for (let i = 0; i < active.length; i++) {
    if (!done[i]) continue;
    const keep = active.filter((_, j) => j !== i);
    // Slots still waiting for their own replacement don't count for the mechanic and hard rules
    const effective = active.filter((_, j) => j !== i && !done[j]);
    const next = chooseReplacement({ rng, keep, effective, completedIds, skippedIds, keepOut: justCompleted, completedCount });
    completedIds = [...next.completedIds];
    skippedIds = [...next.skippedIds];
    active[i] = next.slot;
    done[i] = false;
  }
  const next: MissionsState = { version: 1, active: toSlots(active), completedIds, skippedIds, completedCount, lastSettledRunId: runId };
  return { state: next, completed, progress: bankedProgress(next) };
}

/**
 * Replaces one active mission with an unseen one of the same or a lower tier, for a player who
 * is stuck. Not a completion: `completedIds` and `completedCount` are untouched, and the slot's
 * banked progress is dropped. The skipped mission is remembered in `skippedIds` and not offered
 * again until the pool recycles (so skipping twice cannot bounce back to it). How often a skip is
 * offered is up to the UI.
 * @param state - The saved missions.
 * @param slotIndex - 0, 1 or 2.
 * @param rng - Randomness for the replacement.
 * @throws RangeError for a slot index outside the active slots.
 */
export function skipMission(state: MissionsState, slotIndex: number, rng: Rng): MissionsState {
  const skipped = state.active[slotIndex];
  if (!Number.isInteger(slotIndex) || !skipped) throw new RangeError(`No mission slot ${slotIndex}`);
  const keep = state.active.filter((_, j) => j !== slotIndex);
  const tier = getMission(skipped.id)?.tier ?? "hard";
  const next = chooseReplacement({
    rng,
    keep,
    effective: keep,
    completedIds: state.completedIds,
    skippedIds: [...state.skippedIds, skipped.id],
    keepOut: [skipped.id],
    completedCount: state.completedCount,
    tier,
    maxTier: tier,
  });
  const active = state.active.map((slot, j) => (j === slotIndex ? next.slot : slot));
  return { ...state, active: toSlots(active), completedIds: [...next.completedIds], skippedIds: [...next.skippedIds] };
}
