/**
 * Typed game events. One channel for "something notable just happened" so that
 * haptics, voice lines, toasts and sounds can react to the same moments without
 * growing `EngineCallbacks` by one callback per feature.
 *
 * Only events that the Engine actually emits live here; later features add their
 * own variants (new best, skin unlocked) when they emit them.
 */
import type { BiomeId } from "./environments/types";
import type { CrashVariantId } from "./crashes/types";
import type { ObstacleType } from "./types";
import type { ApproachKind } from "./ApproachHintTrigger";

/** Why a trick chain ended. */
export type ComboEndReason = "expired" | "sketchy" | "crash";

/**
 * Stable identity of a trick, for logic that must not match on display labels
 * ("Double No Hander!"). "grind" is a ride along a rideable obstacle, which scores as a
 * combo link through the same `trickLanded` event (the obstacle is on `grindEnded`).
 */
export type TrickId = "backflip" | "frontflip" | "superman" | "noHander" | "grind";

/** One trick in a landing and how many times it was completed (a "Double" has count 2). */
export interface TrickPart {
  id: TrickId;
  count: number;
}

/**
 * Something notable that happened during a run.
 * - `runStart`: a run began (not fired again when a revive resumes it). `ranked` is false when
 *   the run can't go on the public leaderboard (debug course, IDDQD typed beforehand); the
 *   engine owns this so every way of restarting (pause menu included) resets it together.
 * - `trickLanded`: a trick landing was scored; `points` is what was paid (after the chain
 *   multiplier, which is also given), `big` marks standout tricks (by their base bonus,
 *   see `BIG_TRICK_POINTS`) for stronger feedback. `tricks` says what was landed (one entry
 *   per trick, two for a pose + flip combination), built from the same data as the display
 *   `label`; match on it, never on the label.
 * - `comboChanged`: a landing extended the trick chain.
 * - `comboEnded`: a chain of 2+ links ended; `reason` tells a time-out ("expired") or a
 *   sketchy landing ("sketchy") from a "crash", which pays no cash-in.
 * - `grindEnded`: a ride along a rideable obstacle long enough to score ended (rolled off or
 *   jumped off); `points` is what was paid after the chain multiplier. Fires after the
 *   `trickLanded` / `comboChanged` events of the combo link it created.
 * - `crash`: the rider crashed (fires before any ambulance revive); `variant` is the id of the
 *   crash animation that plays ("classic", "faceplant", "treeHang", "carBonk", ...), so voice
 *   lines and sounds can match it.
 * - `revive`: the ambulance brought the rider back.
 * - `biomeChanged`: the transition into a new biome started (this is the moment the voice
 *   announces it; the obstacle pool only switches at 50% of the transition, so the scenery
 *   and the obstacles lag this event).
 * - `obstacleApproaching`: the first ramp (`kind: "ramp"`) or rideable obstacle (`"rideable"`) of
 *   the run came within hint range ahead of the rider, at most once per kind per run (see
 *   `APPROACH_HINT_DISTANCE`). Never fired on the debug course.
 * - `bigAir`: fires once per jump, when the rider climbs high enough for a clearly visible
 *   camera zoom-out (well above where the zoom begins, see `BIG_AIR_ZOOM`).
 */
export type GameEvent =
  | { type: "runStart"; ranked: boolean }
  | { type: "trickLanded"; label: string; tricks: readonly TrickPart[]; points: number; sketchy: boolean; big: boolean; multiplier: number }
  | { type: "comboChanged"; links: number; multiplier: number }
  | { type: "comboEnded"; links: number; multiplier: number; total: number; reason: ComboEndReason }
  | { type: "grindEnded"; obstacle: ObstacleType; points: number }
  | { type: "crash"; variant: CrashVariantId }
  | { type: "revive" }
  | { type: "biomeChanged"; biome: BiomeId }
  | { type: "obstacleApproaching"; kind: ApproachKind }
  | { type: "bigAir" };

/** Receives every engine event; used by React screens for haptics, toasts, etc. */
export type GameEventHandler = (event: GameEvent) => void;
