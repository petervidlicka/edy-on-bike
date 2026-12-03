/**
 * Connects game events and the player's vibration setting to `lib/haptics`, so both
 * the single-player and multiplayer screens buzz the same way. The engine itself
 * stays platform-free.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { GameEvent } from "@/game/events";
import { canVibrate, haptic, setHapticsEnabled, type HapticKind } from "@/lib/haptics";
import { useStoredFlag } from "./useStoredFlag";

/** Multiplier from which a clean landing gets the heavy thump. */
const BIG_MULTIPLIER = 3;

const noopSubscribe = () => () => {};

/**
 * Maps an engine event to the haptic pattern it should trigger, or null when the event
 * stays silent. One buzz per landing: `trickLanded` decides the strength, so `comboChanged`
 * and `grindEnded` (which fire alongside it) are deliberately ignored. Regular jumps stay
 * silent; only high ramp/container launches (`bigAir`) get a light tap.
 * @param event - Any event emitted by the engine.
 * @returns The haptic kind to fire, or null.
 * @example
 * hapticForGameEvent({ type: "crash", variant: "classic" }); // "crash"
 */
export function hapticForGameEvent(event: GameEvent): HapticKind | null {
  switch (event.type) {
    case "trickLanded":
      if (event.sketchy) return "tap";
      return event.big || event.multiplier >= BIG_MULTIPLIER ? "bigLand" : "land";
    case "bigAir":
      return "tap";
    case "crash":
      return "crash";
    case "revive":
      return "success";
    default:
      return null;
  }
}

/**
 * Whether the vibration toggle should be shown. False on the server and during
 * hydration, so prerendered markup matches.
 * @returns True on devices that can vibrate.
 */
export function useCanVibrate(): boolean {
  return useSyncExternalStore(noopSubscribe, canVibrate, () => false);
}

/**
 * Persisted vibration setting plus an event handler that buzzes for landings, big air,
 * crashes and revives.
 * @returns `onGameEvent` for `useGameEngine`, and the setting with its toggle.
 * @example
 * const { onGameEvent, vibrationOn, toggleVibration } = useHapticFeedback();
 */
export function useHapticFeedback(): {
  onGameEvent: (event: GameEvent) => void;
  vibrationOn: boolean;
  toggleVibration: () => void;
} {
  const [vibrationOff, toggleVibration] = useStoredFlag("edy-vibration-off", false);
  const vibrationOn = !vibrationOff;

  useEffect(() => {
    setHapticsEnabled(vibrationOn);
  }, [vibrationOn]);

  const onGameEvent = useCallback((event: GameEvent) => {
    const kind = hapticForGameEvent(event);
    if (kind) haptic(kind);
  }, []);

  return { onGameEvent, vibrationOn, toggleVibration };
}
