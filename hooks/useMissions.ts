/**
 * Missions for the single-player screen: hydration-safe saved state, live progress for the
 * current run, the in-run completion toast, settlement and skipping. Decisions live in the pure
 * `missionRun` module; this hook only wires them to React, the engine and storage.
 *
 * Runs are not observed through engine events. A light poll of `engine.getRunStats()` while
 * the run is on feeds the progress and the toast (a quarter-second of lag is invisible), which
 * keeps the engine free of any missions coupling. A run gets its id lazily the first time it is
 * looked at and loses it when it is settled, so every run is settled exactly once.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Engine } from "@/game/Engine";
import { MISSIONS_STORAGE_KEY, progressFor, skipMission } from "@/game/Missions";
import { GameState } from "@/game/types";
import type { EngineStats } from "./engineStats";
import {
  buildRows,
  createRunId,
  EMPTY_RUN_STATS,
  findNewlyCompleted,
  sameProgress,
  settleRun,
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
  /** True while the pause menu is up: progress is refreshed so the menu shows the current value. */
  paused: boolean;
  /** True while the bike-unlock toast is showing, so the mission toast waits for the lane. */
  toastHeld: boolean;
}

/** What the screen gets back. */
export interface MissionsHandle {
  /** The three active missions with live progress; empty before hydration. */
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
  /** Replaces one active mission with an easier-or-equal unseen one (see `skipMission`). */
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
  const { message: toastMessage, enqueue: enqueueToast, clear: clearToast } = useMissionToast(toastHeld);

  // The run being tracked (null between runs) and the missions already announced in it
  const runIdRef = useRef<string | null>(null);
  const announcedRef = useRef<Set<string>>(new Set());

  /** Starts tracking a run if none is, with a fresh id and nothing announced. */
  const ensureRun = useCallback((): string => {
    if (runIdRef.current === null) {
      runIdRef.current = createRunId();
      announcedRef.current = new Set();
    }
    return runIdRef.current;
  }, []);

  /** Reads the engine, updates live progress and announces newly reached goals. */
  const refresh = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    ensureRun();
    const current = store.getState();
    const next = progressFor(current, engine.getRunStats(), stats.getScore());
    setProgress((prev) => (sameProgress(prev, next) ? prev : next));
    const fresh = findNewlyCompleted(current, next, announcedRef.current);
    if (fresh.length === 0) return;
    fresh.forEach((m) => announcedRef.current.add(m.id));
    enqueueToast(fresh.map((m) => m.title));
  }, [engineRef, stats, ensureRun, enqueueToast]);

  /** Settles the tracked run with the given final numbers; returns what it did to the missions. */
  const settle = useCallback(
    (score: number): RunMissionResult | null => {
      const engine = engineRef.current;
      if (!engine || engine.getState() === GameState.IDLE) return null;
      const runId = ensureRun();
      const outcome = settleRun(store.getState(), runId, engine.getRunStats(), score, Math.random);
      runIdRef.current = null;
      if (outcome.missions !== store.getState()) store.commit(outcome.missions);
      clearToast();
      setProgress(null);
      return outcome.result;
    },
    [engineRef, ensureRun, clearToast],
  );

  // Poll while the run is on
  useEffect(() => {
    if (gameState !== GameState.RUNNING) return;
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [gameState, refresh]);

  // The pause menu shows live progress, so read it at the moment the menu opens
  useEffect(() => {
    if (paused && engineRef.current?.getState() !== GameState.IDLE) refresh();
  }, [paused, engineRef, refresh]);

  // Game over settles the run before the screen paints, so its slots show on the first frame.
  // Idempotent: the run id is dropped on settlement, and the core ignores a repeated id anyway.
  useLayoutEffect(() => {
    if (gameState !== GameState.GAME_OVER) return;
    // The result belongs to the screen that is showing, so it is set as the game-over state arrives
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResult(settle(finalScore));
  }, [gameState, finalScore, settle]);

  // A first visit's fresh draw must survive a reload even if no run ever finishes
  useEffect(() => {
    store.persist();
  }, []);

  // A skipped mission starts from this run's stats, so show (and announce) it right away
  const skip = useCallback(
    (slot: number) => {
      store.commit(skipMission(store.getState(), slot, Math.random));
      refresh();
    },
    [refresh],
  );

  const rows = useMemo(
    () => (missions ? buildRows(missions, progress ?? progressFor(missions, EMPTY_RUN_STATS, 0)) : []),
    [missions, progress],
  );

  const endRun = useCallback(() => void settle(stats.getScore()), [settle, stats]);

  return { rows, result, toast: toastMessage, endRun, skip };
}
