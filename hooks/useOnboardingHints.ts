/**
 * Shows each first-time gameplay hint (ramp, rideable, first trick) once per install.
 * "Seen" is stored per hint in localStorage, read lazily when an event arrives (never during
 * render), so prerendered pages stay hydration-safe and blocked storage just means the hint
 * can repeat on the next visit, not within the session.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameEvent } from "@/game/events";
import { GameState } from "@/game/types";
import { hintForEvent, ONBOARDING_HINT_TEXT, type OnboardingHintId } from "./onboardingHints";

/** How long a hint stays on screen. */
const HINT_MS = 3000;

const storageKey = (id: OnboardingHintId) => `edy-hint-${id}-seen`;

function isStored(id: OnboardingHintId): boolean {
  try {
    return localStorage.getItem(storageKey(id)) === "1";
  } catch {
    return false;
  }
}

function store(id: OnboardingHintId): void {
  try {
    localStorage.setItem(storageKey(id), "1");
  } catch {
    // Storage full or disabled: the in-memory set still stops repeats this session
  }
}

/**
 * @param gameState - Current engine state; a hint never outlives the run it appeared in.
 * @param enabled - False for runs that must stay hint-free (none today in single-player; kept so callers can opt out).
 * @returns `onGameEvent` to feed from the engine, and the hint text to show (null when none).
 * Only one hint shows at a time; an event arriving while one is up is skipped and stays unseen.
 * @example
 * const { onGameEvent, hint } = useOnboardingHints(gameState);
 */
export function useOnboardingHints(
  gameState: GameState,
  enabled = true,
): { onGameEvent: (event: GameEvent) => void; hint: string | null } {
  const [hint, setHint] = useState<string | null>(null);
  const seenRef = useRef<Set<OnboardingHintId>>(new Set());
  const visibleRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    visibleRef.current = false;
    setHint(null);
  }, []);

  const onGameEvent = useCallback(
    (event: GameEvent) => {
      if (!enabled || visibleRef.current) return;
      const seen = seenRef.current;
      // Pull stored flags in only for the hint this event could raise
      const id = hintForEvent(event, seen);
      if (!id) return;
      if (isStored(id)) {
        seen.add(id);
        return;
      }
      seen.add(id);
      store(id);
      visibleRef.current = true;
      setHint(ONBOARDING_HINT_TEXT[id]);
      timerRef.current = setTimeout(hide, HINT_MS);
    },
    [enabled, hide],
  );

  // Leaving the run (crash, pause-menu restart, home) drops any hint still showing
  useEffect(() => {
    if (gameState !== GameState.RUNNING) {
      // Hiding the hint when the run ends is the point of this effect
      // eslint-disable-next-line react-hooks/set-state-in-effect
      hide();
    }
  }, [gameState, hide]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return { onGameEvent, hint };
}
