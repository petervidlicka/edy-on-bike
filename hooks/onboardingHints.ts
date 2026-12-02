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
