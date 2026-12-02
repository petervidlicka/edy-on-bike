/**
 * Shared types for the missions system: what a mission is (pure data), and the plain-JSON
 * state that is saved between runs. Kept apart from the pool and the logic so the UI can
 * import types without pulling in either.
 */
import type { BiomeId } from "../environments/types";
import type { TallyTrickId } from "../RunStats";
import type { ObstacleType } from "../types";

/** How hard a mission is; the refill rule ramps from easy towards hard as the player completes missions. */
export type MissionTier = "easy" | "medium" | "hard";

/**
 * `"run"`: must be achieved within a single run (progress resets every run).
 * `"total"`: accumulates across runs (progress is banked when a run ends).
 */
export type MissionScope = "run" | "total";

/**
 * The mechanic a mission teaches. The refill avoids two active missions of the same group,
 * so the player is nudged to try different things instead of three flip goals at once.
 */
export type MissionGroup = "flip" | "pose" | "poseFlip" | "landings" | "clean" | "combo" | "grind" | "bigAir" | "biome" | "variety" | "score";

/**
 * Declarative description of what a mission measures in one run. Missions are data, so a new
 * one is a new row in the pool and cannot drift from the evaluation code.
 * - `trickCount`: completions of the given tricks (a "Double" counts 2).
 * - `trickBest`: the most completions of the given tricks in one landing (3 for a Triple).
 * - `landingHas`: landings that contain every listed part with at least its count (a Superman
 *   Double Backflip contains a Superman and a Backflip), clean or sketchy.
 * - `distinctTricks`: how many different air tricks were landed.
 * - `landings`: all trick landings, clean or sketchy.
 * - `cleanLandings`: trick landings that were not sketchy.
 * - `comboLinks`: most links in one chain (multiplier goals are expressed as links, so progress is whole numbers).
 * - `bigAirs`: big-air jumps.
 * - `grinds`: rides along any rideable obstacle, or only along the listed obstacle types.
 * - `biome`: 1 once the biome was reached, else 0.
 * - `score`: the run's final score (not part of `RunStats`, so passed to the evaluation).
 */
export type MissionMeasure =
  | { readonly kind: "trickCount"; readonly tricks: readonly TallyTrickId[] }
  | { readonly kind: "trickBest"; readonly tricks: readonly TallyTrickId[] }
  | { readonly kind: "landingHas"; readonly parts: readonly { readonly id: TallyTrickId; readonly count: number }[] }
  | { readonly kind: "distinctTricks" }
  | { readonly kind: "landings" }
  | { readonly kind: "cleanLandings" }
  | { readonly kind: "comboLinks" }
  | { readonly kind: "bigAirs" }
  | { readonly kind: "grinds"; readonly obstacles?: readonly ObstacleType[] }
  | { readonly kind: "biome"; readonly biome: BiomeId }
  | { readonly kind: "score" };

/** One mission in the pool. */
export interface MissionDefinition {
  /** Stable across releases: it is what the saved state refers to, so never reuse or rename one. */
  readonly id: string;
  /** Short player-facing goal, at most `MISSION_TITLE_MAX` characters. */
  readonly title: string;
  readonly tier: MissionTier;
  readonly scope: MissionScope;
  /** Value of the measure at which the mission is complete. */
  readonly target: number;
  readonly group: MissionGroup;
  readonly measure: MissionMeasure;
}

/** One of the active missions and what the player has banked towards it. */
export interface MissionSlot {
  readonly id: string;
  /** Banked progress from finished runs; only used by `"total"` missions (0 for `"run"`). */
  readonly progress: number;
}

/** Number of missions that are active at once. */
export const ACTIVE_MISSION_COUNT = 3;

/** The three active missions. */
export type MissionSlots = readonly [MissionSlot, MissionSlot, MissionSlot];

/** Everything that is saved: plain JSON, versioned for later migrations. */
export interface MissionsState {
  readonly version: 1;
  readonly active: MissionSlots;
  /** Missions skipped since the pool last recycled; not offered again until it does. */
  readonly skippedIds: readonly string[];
  /** Id of the last run that was settled, so settling the same run twice changes nothing. */
  readonly lastSettledRunId: string | null;
  /** Missions completed since the pool last recycled; they are not offered again until it does. */
  readonly completedIds: readonly string[];
  /** Missions completed over the whole lifetime; drives the difficulty ramp (survives pool recycling). */
  readonly completedCount: number;
}
