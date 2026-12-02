/**
 * Pure rules that sit between the missions core and the UI: turning progress into the rows
 * the screens draw, spotting which missions a run has just completed, and settling a finished
 * run into a result the game-over screen can show. No React, no storage, no clock (except
 * `createRunId`), so the "exactly once" and "unranked runs count for nothing" rules are testable.
 */
import {
  completeRun,
  getMission,
  progressFor,
  type MissionDefinition,
  type MissionsState,
  type Rng,
} from "@/game/Missions";
import { createRunStats, type RunStats } from "@/game/RunStats";

/** One active mission as a screen draws it. */
export interface MissionRow {
  /** Index of the slot (0 to 2): what `skipMission` takes. */
  readonly slot: number;
  readonly id: string;
  readonly title: string;
  /** Progress towards `target`, already clamped to it. */
  readonly progress: number;
  readonly target: number;
  readonly done: boolean;
  /** Title of the mission that took this slot after settlement; null when nothing replaced it. */
  readonly replacedBy: string | null;
}

/** What a settled run did to the missions, for the game-over screen. */
export interface RunMissionResult {
  /** One row per slot as the run left it, with completed slots marked done and what replaced them. */
  readonly rows: readonly MissionRow[];
  /** Number of missions this run completed. */
  readonly completedCount: number;
}

/** What settling a run produced: the state to keep and, when the run counted, its result. */
export interface RunSettlementOutcome {
  readonly missions: MissionsState;
  /** Null for a run that did not count (unranked) or was already settled. */
  readonly result: RunMissionResult | null;
}

/** An empty run, for showing banked progress when no run is in play yet. */
export const EMPTY_RUN_STATS: RunStats = createRunStats("suburban");

let runCounter = 0;

/**
 * A unique id for one run, the idempotency key for `completeRun`. Unique across page loads
 * (timestamp) and within one (counter).
 * @example
 * const runId = createRunId();
 */
export function createRunId(): string {
  runCounter += 1;
  return `${Date.now().toString(36)}-${runCounter}`;
}

/**
 * Builds the rows to draw for the active missions at some progress.
 * @param missions - The saved missions.
 * @param progress - One number per slot (see `progressFor`).
 * @returns One row per slot whose mission still exists in the pool.
 */
export function buildRows(missions: MissionsState, progress: readonly number[]): readonly MissionRow[] {
  const rows: MissionRow[] = [];
  missions.active.forEach((slot, index) => {
    const mission = getMission(slot.id);
    if (!mission) return;
    const value = Math.min(mission.target, progress[index] ?? 0);
    rows.push({
      slot: index,
      id: mission.id,
      title: mission.title,
      progress: value,
      target: mission.target,
      done: value >= mission.target,
      replacedBy: null,
    });
  });
  return rows;
}

/** Whether two progress lists are identical, so a poll that found nothing new causes no re-render. */
export function sameProgress(a: readonly number[] | null, b: readonly number[]): boolean {
  return a !== null && a.length === b.length && a.every((value, i) => value === b[i]);
}

/**
 * The missions whose goal the run has reached and that were not yet announced this run.
 * @param missions - The saved missions.
 * @param progress - Live progress, one number per slot.
 * @param announced - Ids already announced in this run.
 * @returns Missions to announce, in slot order.
 */
export function findNewlyCompleted(
  missions: MissionsState,
  progress: readonly number[],
  announced: ReadonlySet<string>,
): readonly MissionDefinition[] {
  const fresh: MissionDefinition[] = [];
  missions.active.forEach((slot, index) => {
    const mission = getMission(slot.id);
    if (mission && !announced.has(mission.id) && (progress[index] ?? 0) >= mission.target) fresh.push(mission);
  });
  return fresh;
}

/**
 * Settles a finished run against the missions. Call it once per run (the caller drops its run
 * id afterwards); settling the same `runId` again changes nothing and returns no result.
 * @param missions - The saved missions before the run counts.
 * @param runId - Unique per run.
 * @param stats - The run's final stats.
 * @param score - The run's final score.
 * @param rng - Randomness for the replacement missions.
 * @returns The new missions plus the result rows, or a null result when the run did not count.
 * @example
 * const { missions: next, result } = settleRun(missions, runId, engine.getRunStats(), finalScore, Math.random);
 */
export function settleRun(
  missions: MissionsState,
  runId: string,
  stats: RunStats,
  score: number,
  rng: Rng,
): RunSettlementOutcome {
  const settlement = completeRun(missions, stats, score, runId, rng);
  // The core hands back the very same object when the run did not count or was already settled
  if (settlement.state === missions) return { missions, result: null };

  const before = buildRows(missions, progressFor(missions, stats, score));
  const completedIds = new Set(settlement.completed.map((m) => m.id));
  const rows = before.map((row): MissionRow => {
    if (!completedIds.has(row.id)) return row;
    const next = settlement.state.active[row.slot];
    return { ...row, progress: row.target, done: true, replacedBy: next ? (getMission(next.id)?.title ?? null) : null };
  });
  return { missions: settlement.state, result: { rows, completedCount: settlement.completed.length } };
}

/**
 * The skip rule: a mission may be skipped only between runs, on the game-over screen of a run
 * that counted, and at most once per settled run (the next settlement grants a new skip). Skipping
 * mid-run is not offered, because the new mission would be measured against the run in progress
 * and could complete at once.
 * @param result - The settled run's result; null for an unranked run or when no run has ended.
 * @param skipUsed - Whether this settled run's skip has already been spent.
 */
export function skipAllowed(result: RunMissionResult | null, skipUsed: boolean): boolean {
  return result !== null && !skipUsed;
}

/**
 * Updates a game-over result after a skip: the skipped slot shows its new mission measured
 * against an empty run (so it reads 0 / N and can only count from the next run); other rows stay.
 * @param result - The result being shown.
 * @param slot - The skipped slot.
 * @param missions - The missions after the skip.
 */
export function applySkipToResult(result: RunMissionResult, slot: number, missions: MissionsState): RunMissionResult {
  const fresh = buildRows(missions, progressFor(missions, EMPTY_RUN_STATS, 0)).find((row) => row.slot === slot);
  if (!fresh) return result;
  return { ...result, rows: result.rows.map((row) => (row.slot === slot ? fresh : row)) };
}
