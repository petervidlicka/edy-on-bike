/**
 * Missions for the single-player screen: hydration-safe saved state, live progress for the
 * current run, the in-run completion toast, settlement and skipping. Decisions live in the pure
 * `missionRun` module; this hook only wires them to React, the engine and storage.
 *
 * Runs are not observed through engine events. A light poll of `engine.getRunStats()` while
 * the run is on feeds the toast (a quarter-second of lag is invisible), which keeps the engine
 * free of any missions coupling. Live progress lives in a ref and reaches React state only when
 * the pause menu opens or a toast fires, so the poll does not re-render the game screen. A run
 * gets its id lazily the first time it is looked at and loses it when it is settled, so every
 * run is settled exactly once.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Engine } from "@/game/Engine";
import { MISSIONS_STORAGE_KEY, progressFor, skipMission } from "@/game/Missions";
import { GameState } from "@/game/types";
import { haptic } from "@/lib/haptics";
import type { EngineStats } from "./engineStats";
import {
  applySkipToResult,
  buildRows,
  createRunId,
  EMPTY_RUN_STATS,
  findNewlyCompleted,
  settleRun,
  skipAllowed,
  type MissionRow,
  type RunMissionResult,
} from "./missionRun";
import { createMissionsStore } from "./missionsStore";
import { useMissionToast } from "./useMissionToast";

/** How often live progress is read while a run is on. */
const POLL_MS = 250;

const store = createMissionsStore(() => window.localStorage, Math.random);

/** Subscribes to this tab's changes and to other tabs writing the saved missions. */
function subscribe(onChange: () => void): () => void {
  const unsubscribe = store.subscribe(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MISSIONS_STORAGE_KEY) store.invalidate();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    unsubscribe();
    window.removeEventListener("storage", onStorage);
  };
}

/** What `useMissions` needs from the game screen. */
export interface UseMissionsOptions {
  engineRef: React.RefObject<Engine | null>;
  /** The engine's live score store; the score is not part of `RunStats`. */
  stats: EngineStats;
  gameState: GameState;
  /** Final score of the last finished run (valid once `gameState` is GAME_OVER). */
  finalScore: number;
  /** True while the pause menu is up: progress is read once so the menu shows the current value. */
  paused: boolean;
  /** True while the bike-unlock toast is showing, so the mission toast waits for the lane. */
  toastHeld: boolean;
}

/** What the screen gets back. */
export interface MissionsHandle {
  /** The three active missions with progress as of the last pause or toast; empty before hydration. */
  rows: readonly MissionRow[];
  /** What the run that just ended did to the missions; null for an unranked run or before game over. */
  result: RunMissionResult | null;
  /** Text of the in-run "Mission complete" toast, or null. */
  toast: string | null;
  /**
   * Ends the current run for missions now (the player restarts or goes home from the pause
   * menu). Call it BEFORE the engine restarts, while its stats still describe the run. Does
   * nothing when no run is in play, and never settles a run twice.
   */
  endRun: () => void;
  /** Whether Skip is on offer: after a counted run, once per settled run (see `skipAllowed`). */
  canSkip: boolean;
  /** Replaces one unfinished mission of the settled run with an unseen one (see `skipMission`). */
  skip: (slot: number) => void;
}

/**
 * @param options - Engine, score store and screen state (see `UseMissionsOptions`).
 * @returns Rows, last result, toast text and the `endRun` / `skip` actions.
 * @example
 * const missions = useMissions({ engineRef, stats, gameState, finalScore, paused: userPaused, toastHeld: unlockToast !== null });
 */
export function useMissions({ engineRef, stats, gameState, finalScore, paused, toastHeld }: UseMissionsOptions): MissionsHandle {
  // Server and hydration renders see null, then React swaps in the stored missions
  const missions = useSyncExternalStore(subscribe, store.getState, () => null);
  const [progress, setProgress] = useState<readonly number[] | null>(null);
  const [result, setResult] = useState<RunMissionResult | null>(null);
  const [skipUsed, setSkipUsed] = useState(false);
  const { message: toastMessage, enqueue: enqueueToast, clear: clearToast } = useMissionToast(toastHeld);

  // The run being tracked (null between runs), what was announced in it and its latest progress
  const runIdRef = useRef<string | null>(null);
  const announcedRef = useRef<Set<string>>(new Set());
  const progressRef = useRef<readonly number[] | null>(null);
  const unrankedHandledRef = useRef(false);
  // Set on settlement at game over, cleared when the state leaves it, so the layout effect never settles one game over twice
  const settledThisGameOverRef = useRef(false);
  // The shown result and whether its skip is spent, readable synchronously (a double tap must not skip twice)
  const resultRef = useRef<RunMissionResult | null>(null);
  const skipUsedRef = useRef(false);

  /** Starts tracking a run if none is, with a fresh id and nothing announced. */
  const ensureRun = useCallback((): string => {
    if (runIdRef.current === null) {
      runIdRef.current = createRunId();
      announcedRef.current = new Set();
      unrankedHandledRef.current = false;
      progressRef.current = null;
    }
    return runIdRef.current;
  }, []);

  /**
   * Reads the engine, keeps live progress in a ref and announces newly reached goals.
   * @param publish - Also push the progress to React state (pause menu opening).
   */
  const refresh = useCallback(
    (publish: boolean) => {
      const engine = engineRef.current;
      if (!engine) return;
      ensureRun();
      const runStats = engine.getRunStats();
      // A run that stopped counting (IDDQD) drops its toasts and what it announced
      if (!runStats.ranked && !unrankedHandledRef.current) {
        unrankedHandledRef.current = true;
        announcedRef.current = new Set();
        clearToast();
      }
      const current = store.getState();
      const next = progressFor(current, runStats, stats.getScore());
      progressRef.current = next;
      const fresh = findNewlyCompleted(current, next, announcedRef.current);
      if (fresh.length > 0) {
        fresh.forEach((m) => announcedRef.current.add(m.id));
        enqueueToast(fresh.map((m) => m.title));
        haptic("success");
      }
      if (publish || fresh.length > 0) setProgress(next);
    },
    [engineRef, stats, ensureRun, enqueueToast, clearToast],
  );

  /** Settles the tracked run with the given final numbers; returns what it did to the missions. */
  const settle = useCallback(
    (score: number): RunMissionResult | null => {
      const engine = engineRef.current;
      if (!engine || engine.getState() === GameState.IDLE) return null;
      const runId = ensureRun();
      // Another tab may have settled meanwhile: build on what is saved, never overwrite it
      store.reload();
      const before = store.getState();
      const outcome = settleRun(before, runId, engine.getRunStats(), score, Math.random);
      runIdRef.current = null;
      progressRef.current = null;
      if (outcome.missions !== before) store.commit(outcome.missions);
      clearToast();
      setProgress(null);
      return outcome.result;
    },
    [engineRef, ensureRun, clearToast],
  );

  // Poll while the run is on and not paused (the stats are frozen then)
  useEffect(() => {
    if (gameState !== GameState.RUNNING || paused) return;
    refresh(false);
    const timer = setInterval(() => refresh(false), POLL_MS);
    return () => clearInterval(timer);
  }, [gameState, paused, refresh]);

  // The pause menu shows live progress, so read it once at the moment the menu opens
  useEffect(() => {
    if (paused && engineRef.current?.getState() !== GameState.IDLE) refresh(true);
  }, [paused, engineRef, refresh]);

  // Game over settles the run before the screen paints, so its slots show on the first frame.
  // The ref keeps one game over from being settled twice if the effect ever re-runs (Fast
  // Refresh, a changed dependency): `settle` would mint a new run id and count the run again.
  useLayoutEffect(() => {
    if (gameState !== GameState.GAME_OVER) {
      settledThisGameOverRef.current = false;
      return;
    }
    if (settledThisGameOverRef.current) return;
    settledThisGameOverRef.current = true;
    const settled = settle(finalScore);
    resultRef.current = settled;
    skipUsedRef.current = false;
    // The result belongs to the screen that is showing, so it is set as the game-over state arrives
    setResult(settled);
    setSkipUsed(false);
  }, [gameState, finalScore, settle]);

  // A first visit's fresh draw must survive a reload even if no run ever finishes
  useEffect(() => {
    store.persist();
  }, []);

  const skip = useCallback((slot: number) => {
    const shown = resultRef.current;
    if (!shown || !skipAllowed(shown, skipUsedRef.current)) return;
    // Build on what is saved (another tab may have changed it) and only skip the mission that was shown
    store.reload();
    const before = store.getState();
    const row = shown.rows.find((r) => r.slot === slot);
    if (!row || row.done || before.active[slot]?.id !== row.id) return;
    skipUsedRef.current = true;
    const after = skipMission(before, slot, Math.random);
    store.commit(after);
    const updated = applySkipToResult(shown, slot, after);
    resultRef.current = updated;
    setResult(updated);
    setSkipUsed(true);
  }, []);

  const rows = useMemo(
    () => (missions ? buildRows(missions, progress ?? progressFor(missions, EMPTY_RUN_STATS, 0)) : []),
    [missions, progress],
  );

  const endRun = useCallback(() => void settle(stats.getScore()), [settle, stats]);

  return { rows, result, toast: toastMessage, endRun, canSkip: skipAllowed(result, skipUsed), skip };
}
