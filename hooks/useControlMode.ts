/**
 * The player's touch control style (D-pad, swipe or both): one setting per device, read by the
 * input hook, the HUDs and the pause menu so they always agree.
 */
import { useSyncExternalStore } from "react";
import { isTouchDevice } from "@/lib/platform";
import { useStoredChoice } from "./useStoredChoice";

/** D-pad: on-screen pad only. Swipe: swipes on the right half, no pad. Both: pad and swipes. */
export const CONTROL_MODES = ["dpad", "swipe", "both"] as const;

/** One of {@link CONTROL_MODES}. */
export type ControlMode = (typeof CONTROL_MODES)[number];

/** Mode for players who never chose one: the D-pad, so existing players see no change until they opt in. */
export const DEFAULT_CONTROL_MODE: ControlMode = "dpad";

/** Human labels for the pause menu toggle, in display order. */
export const CONTROL_MODE_LABELS: Record<ControlMode, string> = {
  dpad: "D-Pad",
  swipe: "Swipe",
  both: "Both",
};

const CONTROL_MODE_KEY = "edy-control-mode";

/**
 * Whether swipes are active in a mode.
 * @param mode - The control mode.
 * @returns True for swipe and both.
 */
export function usesSwipe(mode: ControlMode): boolean {
  return mode !== "dpad";
}

/**
 * Whether the on-screen trick D-pad is shown in a mode.
 * @param mode - The control mode.
 * @returns True for dpad and both.
 */
export function showsDpad(mode: ControlMode): boolean {
  return mode !== "swipe";
}

/**
 * Persisted control mode with a setter; changes reach every component using it immediately.
 * @returns `[mode, setMode]`.
 * @example
 * const [controlMode, setControlMode] = useControlMode();
 */
export function useControlMode(): [ControlMode, (mode: ControlMode) => void] {
  return useStoredChoice(CONTROL_MODE_KEY, CONTROL_MODES, DEFAULT_CONTROL_MODE);
}

/** Re-evaluates when a mouse or finger becomes the primary pointer (e.g. a tablet docked to a keyboard). */
function subscribeCoarsePointer(onChange: () => void): () => void {
  const query = window.matchMedia("(pointer: coarse)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Whether this is a phone or tablet, so the control-style toggle is only offered where swiping
 * is possible. Follows `(pointer: coarse)` changes; the native app is always touch. False on the server and during hydration, so prerendered markup matches.
 * @returns True on touch devices.
 */
export function useIsTouchDevice(): boolean {
  return useSyncExternalStore(subscribeCoarsePointer, isTouchDevice, () => false);
}
