/**
 * The in-memory home of the saved missions: loads them lazily from storage, hands React a
 * snapshot that stays the same object until something changes (what `useSyncExternalStore`
 * needs), and saves every change. Storage is injected so tests run without a DOM. Problems
 * are reported (console), never swallowed; a save blocked by newer stored data is skipped so
 * that data is never destroyed.
 */
import {
  loadMissions,
  saveMissions,
  type MissionsState,
  type MissionsStorage,
  type Rng,
} from "@/game/Missions";

/** Handle on the missions for the lifetime of the page. */
export interface MissionsStore {
  /** Registers a change listener; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** The current missions (loaded on first call). The same object until `commit` or `invalidate`. */
  getState(): MissionsState;
  /** Replaces the missions, saves them and wakes the listeners. */
  commit(next: MissionsState): void;
  /** Saves the current missions without changing them (a first visit's fresh draw must stick). */
  persist(): void;
  /**
   * Re-reads storage and, if another tab changed the missions, adopts that state and wakes the
   * listeners. Call before settling or skipping so a change made in another tab is not overwritten.
   * Does nothing while storage is unavailable or the last save failed (memory is then the newest copy).
   */
  reload(): void;
  /** Forgets the loaded state and wakes the listeners so it is re-read (another tab wrote it). */
  invalidate(): void;
}

/** Console surface used for reporting, replaceable in tests. */
export type MissionsLogger = Pick<Console, "warn">;

/** Storage used when the browser denies access: reads find nothing and writes fail loudly once. */
const UNAVAILABLE_STORAGE: MissionsStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error("localStorage is not available");
  },
};

/**
 * @param getStorage - Resolves the storage when first needed; null (or a throw) means unavailable.
 * @param rng - Randomness for a first visit's missions and for repairing a damaged save.
 * @param logger - Where load repairs and save failures are reported.
 * @example
 * const store = createMissionsStore(() => window.localStorage, Math.random, console);
 */
export function createMissionsStore(
  getStorage: () => MissionsStorage | null,
  rng: Rng,
  logger: MissionsLogger = console,
): MissionsStore {
  const listeners = new Set<() => void>();
  let loaded: { state: MissionsState; saveBlocked: boolean } | null = null;
  let reportedSaveFailure = false;
  // True when memory may be newer than storage (unavailable storage, failed save): never reload over it
  let memoryIsNewest = false;

  const resolveStorage = (): MissionsStorage => {
    try {
      const storage = getStorage();
      if (storage) return storage;
    } catch (error) {
      logger.warn("Missions: storage access denied", error);
    }
    memoryIsNewest = true;
    return UNAVAILABLE_STORAGE;
  };

  const ensureLoaded = (): { state: MissionsState; saveBlocked: boolean } => {
    if (!loaded) {
      const result = loadMissions(resolveStorage(), rng);
      for (const issue of result.issues) logger.warn(`Missions: ${issue.code}`, issue.detail);
      loaded = { state: result.state, saveBlocked: result.saveBlocked };
    }
    return loaded;
  };

  const save = (state: MissionsState, saveBlocked: boolean): void => {
    if (saveBlocked) return;
    const result = saveMissions(resolveStorage(), state);
    memoryIsNewest = !result.ok;
    if (!result.ok && !reportedSaveFailure) {
      reportedSaveFailure = true;
      logger.warn("Missions: could not save progress", result.error);
    }
  };

  const notify = (): void => listeners.forEach((listener) => listener());

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => ensureLoaded().state,
    commit(next) {
      const current = ensureLoaded();
      loaded = { state: next, saveBlocked: current.saveBlocked };
      save(next, current.saveBlocked);
      notify();
    },
    persist() {
      const current = ensureLoaded();
      save(current.state, current.saveBlocked);
    },
    reload() {
      if (!loaded || memoryIsNewest) return;
      const fresh = loadMissions(resolveStorage(), rng);
      if (memoryIsNewest || JSON.stringify(fresh.state) === JSON.stringify(loaded.state)) return;
      loaded = { state: fresh.state, saveBlocked: fresh.saveBlocked };
      notify();
    },
    invalidate() {
      loaded = null;
      notify();
    },
  };
}
