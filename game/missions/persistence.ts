/**
 * Saves and loads the missions state through an injected storage (so it works without a DOM and
 * tests can pass a fake). Whatever is stored, loading returns a valid state: bad pieces are
 * replaced and everything still valid is kept. Unlike the cosmetic skin state, nothing here is
 * swallowed silently: both functions report what went wrong, and the caller decides how loudly.
 */
import { chooseReplacement, createInitialMissions, type Rng } from "./logic";
import { getMission } from "./pool";
import { ACTIVE_MISSION_COUNT, type MissionSlot, type MissionSlots, type MissionsState } from "./types";

/** localStorage key; the version suffix lets a future format live beside this one. */
export const MISSIONS_STORAGE_KEY = "edy-missions-state-v1";

/** The storage surface persistence needs (a subset of `Storage`). */
export type MissionsStorage = Pick<Storage, "getItem" | "setItem">;

/** Something loading had to repair. */
export interface MissionsLoadIssue {
  readonly code:
    | "storage-unreadable"
    | "corrupt-json"
    | "not-an-object"
    | "unknown-version"
    | "bad-completed-ids"
    | "bad-slot";
  /** Human-readable detail for logs. */
  readonly detail: string;
}

/** A usable state plus everything that had to be repaired to get it. */
export interface MissionsLoadResult {
  readonly state: MissionsState;
  /** Empty for a clean load or a first visit; the caller may log these. */
  readonly issues: readonly MissionsLoadIssue[];
}

/** Outcome of a save. */
export type MissionsSaveResult = { readonly ok: true } | { readonly ok: false; readonly error: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A slot is kept when its mission still exists; progress is clamped into range. */
function readSlot(raw: unknown): MissionSlot | undefined {
  if (!isRecord(raw) || typeof raw.id !== "string") return undefined;
  const mission = getMission(raw.id);
  if (!mission) return undefined;
  const progress = typeof raw.progress === "number" && Number.isFinite(raw.progress) ? raw.progress : 0;
  return { id: mission.id, progress: mission.scope === "total" ? Math.min(mission.target, Math.max(0, progress)) : 0 };
}

/**
 * Turns whatever was parsed into a valid state, repairing field by field.
 * Unknown versions keep only what is safe to read in any shape (the completed list).
 */
function sanitize(parsed: unknown, rng: Rng, issues: MissionsLoadIssue[]): MissionsState {
  if (!isRecord(parsed)) {
    issues.push({ code: "not-an-object", detail: "stored missions are not an object" });
    return createInitialMissions(rng);
  }

  const knownVersion = parsed.version === 1;
  if (!knownVersion) issues.push({ code: "unknown-version", detail: `unsupported version ${JSON.stringify(parsed.version)}` });

  let completedIds: string[] = [];
  if (Array.isArray(parsed.completedIds)) {
    const ids = parsed.completedIds.filter((id): id is string => typeof id === "string" && getMission(id) !== undefined);
    completedIds = Array.from(new Set(ids));
    if (ids.length !== parsed.completedIds.length) {
      issues.push({ code: "bad-completed-ids", detail: "dropped completed ids that are not known missions" });
    }
  } else if (parsed.completedIds !== undefined) {
    issues.push({ code: "bad-completed-ids", detail: "completedIds is not a list" });
  }
  const rawCount = parsed.completedCount;
  const completedCount = typeof rawCount === "number" && Number.isInteger(rawCount) && rawCount >= completedIds.length
    ? rawCount
    : completedIds.length;

  // Slots: keep each valid one in place, then fill the holes, so one bad slot costs only itself
  const kept: (MissionSlot | undefined)[] = [];
  const seen = new Set<string>();
  const rawSlots = knownVersion && Array.isArray(parsed.active) ? parsed.active : [];
  if (knownVersion && !Array.isArray(parsed.active)) issues.push({ code: "bad-slot", detail: "active is not a list" });
  if (Array.isArray(parsed.active) && parsed.active.length !== ACTIVE_MISSION_COUNT && knownVersion) {
    issues.push({ code: "bad-slot", detail: `expected ${ACTIVE_MISSION_COUNT} slots, found ${parsed.active.length}` });
  }
  for (let i = 0; i < ACTIVE_MISSION_COUNT; i++) {
    const slot = readSlot(rawSlots[i]);
    if (slot && !seen.has(slot.id)) {
      kept.push(slot);
      seen.add(slot.id);
    } else {
      if (knownVersion && i < rawSlots.length) issues.push({ code: "bad-slot", detail: `slot ${i} is invalid, unknown or a duplicate` });
      kept.push(undefined);
    }
  }
  // Slot positions are not meaningful beyond order, so holes are filled one by one
  const active = [...kept];
  for (let i = 0; i < active.length; i++) {
    if (active[i]) continue;
    const others = active.filter((s): s is MissionSlot => s !== undefined);
    const next = chooseReplacement(rng, others, completedIds, [], completedCount);
    completedIds = [...next.completedIds];
    active[i] = next.slot;
  }
  return { version: 1, active: active as unknown as MissionSlots, completedIds, completedCount };
}

/**
 * Loads the saved missions, or a fresh set on a first visit.
 * @param storage - Where to read from (`window.localStorage` in the app).
 * @param rng - Randomness for fresh or repaired slots.
 * @returns A valid state and the list of repairs; a throwing storage gives a fresh state plus a
 *   `storage-unreadable` issue rather than an exception, so the game can always start.
 */
export function loadMissions(storage: MissionsStorage, rng: Rng): MissionsLoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(MISSIONS_STORAGE_KEY);
  } catch (error) {
    return {
      state: createInitialMissions(rng),
      issues: [{ code: "storage-unreadable", detail: error instanceof Error ? error.message : String(error) }],
    };
  }
  if (raw === null) return { state: createInitialMissions(rng), issues: [] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      state: createInitialMissions(rng),
      issues: [{ code: "corrupt-json", detail: error instanceof Error ? error.message : String(error) }],
    };
  }
  const issues: MissionsLoadIssue[] = [];
  const state = sanitize(parsed, rng, issues);
  return { state, issues };
}

/**
 * Saves the missions.
 * @returns `{ ok: false, error }` when storage is full or disabled, instead of throwing or hiding it.
 */
export function saveMissions(storage: MissionsStorage, state: MissionsState): MissionsSaveResult {
  try {
    storage.setItem(MISSIONS_STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}
