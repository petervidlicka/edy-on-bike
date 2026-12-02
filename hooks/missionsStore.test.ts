/**
 * Tests for the missions store: stable snapshots, saving, blocked saves and cross-tab reloads.
 */
import { describe, expect, it, vi } from "vitest";
import { MISSIONS_STORAGE_KEY, createInitialMissions } from "@/game/Missions";
import { createMissionsStore } from "./missionsStore";

const rng = () => 0.5;

/** A Map-backed fake storage that records writes. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const quietLogger = () => ({ warn: vi.fn() });

describe("createMissionsStore", () => {
  it("gives a stable snapshot until the state changes", () => {
    const store = createMissionsStore(() => fakeStorage(), rng, quietLogger());
    expect(store.getState()).toBe(store.getState());
  });

  it("saves a committed state, wakes listeners and serves the new state", () => {
    const storage = fakeStorage();
    const store = createMissionsStore(() => storage, rng, quietLogger());
    const listener = vi.fn();
    store.subscribe(listener);
    const next = { ...store.getState(), completedCount: 4 };
    store.commit(next);
    expect(store.getState()).toBe(next);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.data.get(MISSIONS_STORAGE_KEY) ?? "{}").completedCount).toBe(4);
  });

  it("persists a first visit's fresh draw on request", () => {
    const storage = fakeStorage();
    const store = createMissionsStore(() => storage, rng, quietLogger());
    store.persist();
    expect(storage.data.has(MISSIONS_STORAGE_KEY)).toBe(true);
  });

  it("never writes over data from a newer version", () => {
    const newer = JSON.stringify({ version: 99, whatever: true });
    const storage = fakeStorage({ [MISSIONS_STORAGE_KEY]: newer });
    const logger = quietLogger();
    const store = createMissionsStore(() => storage, rng, logger);
    store.commit({ ...store.getState(), completedCount: 1 });
    store.persist();
    expect(storage.data.get(MISSIONS_STORAGE_KEY)).toBe(newer);
    expect(store.getState().completedCount).toBe(1);
  });

  it("reports an unavailable storage once and keeps the game playable", () => {
    const logger = quietLogger();
    const store = createMissionsStore(() => null, rng, logger);
    const state = store.getState();
    expect(state.active).toHaveLength(3);
    store.commit(state);
    store.commit(state);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("re-reads storage after invalidate", () => {
    const storage = fakeStorage();
    const store = createMissionsStore(() => storage, rng, quietLogger());
    store.getState();
    storage.data.set(MISSIONS_STORAGE_KEY, JSON.stringify({ ...createInitialMissions(rng), completedCount: 7 }));
    store.invalidate();
    expect(store.getState().completedCount).toBe(7);
  });

  it("adopts a state another tab saved when reloading", () => {
    const storage = fakeStorage();
    const store = createMissionsStore(() => storage, rng, quietLogger());
    store.getState();
    storage.data.set(MISSIONS_STORAGE_KEY, JSON.stringify({ ...createInitialMissions(rng), completedCount: 9 }));
    const listener = vi.fn();
    store.subscribe(listener);
    store.reload();
    expect(store.getState().completedCount).toBe(9);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps the in-memory state when storage cannot hold it", () => {
    const store = createMissionsStore(() => null, rng, quietLogger());
    const state = { ...store.getState(), completedCount: 3 };
    store.commit(state);
    store.reload();
    expect(store.getState()).toBe(state);
  });
});
