/**
 * Shows each first-time gameplay hint (ramp, rideable, first trick) once per install.
 * A hint counts as seen only when it stayed up for its full duration during a running game;
 * one cut short (crash, restart, pause, run end) comes back next time. "Seen" is stored per hint
 * in localStorage and read lazily when an event arrives (never during render), so prerendered
 * pages stay hydration-safe and blocked storage just means a hint can repeat on a later visit.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameEvent } from "@/game/events";
import { GameState } from "@/game/types";
import {
  hintForEvent,
  isQueueable,
  ONBOARDING_HINT_TEXT,
  takeQueued,
  type OnboardingHintId,
  type PendingHint,
} from "./onboardingHints";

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
 * @param paused - True while the pause menu is up; hides the hint (unseen) rather than letting it time out behind the menu.
 * @param enabled - False for runs that must stay hint-free (the debug course).
 * @returns `onGameEvent` to feed from the engine, and the hint text to show (null when none).
 * One hint shows at a time; an approach hint arriving meanwhile waits in a one-slot queue and
 * shows when the current one ends if it is still fresh (see `takeQueued`).
 * @example
 * const { onGameEvent, hint } = useOnboardingHints(gameState, userPaused, !debugObstacles);
 */
export function useOnboardingHints(
  gameState: GameState,
  paused: boolean,
  enabled: boolean,
): { onGameEvent: (event: GameEvent) => void; hint: string | null } {
  const [hint, setHint] = useState<string | null>(null);
  const seenRef = useRef<Set<OnboardingHintId>>(new Set());
  const currentRef = useRef<OnboardingHintId | null>(null);
  const pendingRef = useRef<PendingHint | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Drops the visible hint and any queued one without marking anything seen. */
  const cancel = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    currentRef.current = null;
    pendingRef.current = null;
    setHint(null);
  }, []);

  // Held in a ref so the timer callback can chain into the next hint without a dependency loop
  const showRef = useRef<(id: OnboardingHintId) => void>(() => {});
  useEffect(() => {
    showRef.current = (id) => {
      currentRef.current = id;
      setHint(ONBOARDING_HINT_TEXT[id]);
      timerRef.current = setTimeout(() => {
        // Full duration on screen while running: now it counts as seen
        timerRef.current = null;
        currentRef.current = null;
        seenRef.current.add(id);
        store(id);
        setHint(null);
        const next = takeQueued(pendingRef.current, performance.now());
        pendingRef.current = null;
        if (next && !seenRef.current.has(next) && !isStored(next)) showRef.current(next);
      }, HINT_MS);
    };
  }, []);

  const onGameEvent = useCallback(
    (event: GameEvent) => {
      // A pause-menu restart goes RUNNING -> IDLE -> RUNNING in one batch, so the state effect
      // below never sees the run end; its runStart event is what clears the old run's hint.
      if (event.type === "runStart") {
        cancel();
        return;
      }
      if (!enabled) return;
      const id = hintForEvent(event, seenRef.current);
      if (!id) return;
      if (isStored(id)) {
        seenRef.current.add(id);
        return;
      }
      if (currentRef.current) {
        if (isQueueable(id) && id !== currentRef.current) {
          pendingRef.current = { id, queuedAtMs: performance.now() };
        }
        return;
      }
      showRef.current(id);
    },
    [enabled, cancel],
  );

  // Leaving the run (crash, home) or pausing drops any hint still showing, unseen
  useEffect(() => {
    if (gameState !== GameState.RUNNING || paused) {
      // Hiding the hint when the run ends or pauses is the point of this effect
      // eslint-disable-next-line react-hooks/set-state-in-effect
      cancel();
    }
  }, [gameState, paused, cancel]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return { onGameEvent, hint };
}
