/**
 * Pure rules for the one-time onboarding hints: which hint a game event calls for and what it
 * says. Kept free of React and storage so the "once per install" logic can be tested directly.
 */
import type { GameEvent } from "@/game/events";

/** Identifies a hint; also the suffix of its "already shown" storage key. */
export type OnboardingHintId = "ramp" | "rideable" | "trick";

/** Text shown for each hint: two to five words, readable at a glance mid-run. */
export const ONBOARDING_HINT_TEXT: Readonly<Record<OnboardingHintId, string>> = {
  ramp: "Launch & flip!",
  rideable: "Land on top to grind!",
  trick: "Chain tricks to build your multiplier!",
};

/**
 * Decides whether an event should raise a hint.
 * @param event - Any engine event.
 * @param seen - Hints already shown on this install.
 * @returns The hint to show, or null when the event is unrelated or its hint was already seen.
 * A sketchy landing is not a trick worth praising, so it does not count as the first trick.
 * @example
 * hintForEvent({ type: "obstacleApproaching", kind: "ramp" }, new Set()); // "ramp"
 */
export function hintForEvent(event: GameEvent, seen: ReadonlySet<OnboardingHintId>): OnboardingHintId | null {
  let id: OnboardingHintId | null = null;
  switch (event.type) {
    case "obstacleApproaching":
      id = event.kind;
      break;
    case "trickLanded":
      if (!event.sketchy) id = "trick";
      break;
    default:
      break;
  }
  return id && !seen.has(id) ? id : null;
}

/** A hint waiting for the current one to end. */
export interface PendingHint {
  id: OnboardingHintId;
  /** `performance.now()`-style timestamp (ms) of when it was queued. */
  queuedAtMs: number;
}

/**
 * How long a queued hint stays relevant. The engine fires an approach event once, about 1.3 to
 * 2 s before the obstacle arrives; if the current hint ends more than a second after that,
 * the obstacle is nearly on the rider and a late hint is worse than none.
 */
export const QUEUED_HINT_MAX_AGE_MS = 1000;

/**
 * Whether a hint that arrives while another is showing should wait for it. Only the approach
 * hints do: the engine fires them once per run, whereas a trick landing comes round again.
 * @param id - The hint that could not be shown right away.
 */
export function isQueueable(id: OnboardingHintId): boolean {
  return id === "ramp" || id === "rideable";
}

/**
 * Decides whether a queued hint is still worth showing once the current one has ended.
 * @param pending - The queued hint, if any.
 * @param nowMs - Current time on the same clock as `queuedAtMs`.
 * @returns The hint to show now, or null when none is queued or it went stale.
 * @example
 * takeQueued({ id: "ramp", queuedAtMs: 0 }, 800); // "ramp"
 */
export function takeQueued(pending: PendingHint | null, nowMs: number): OnboardingHintId | null {
  if (!pending) return null;
  return nowMs - pending.queuedAtMs <= QUEUED_HINT_MAX_AGE_MS ? pending.id : null;
}
