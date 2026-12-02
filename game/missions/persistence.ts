/**
 * Saves and loads the missions state through an injected storage (so it works without a DOM and
 * tests can pass a fake). Whatever is stored, loading returns a valid state: bad pieces are
 * replaced and everything still valid is kept. Unlike the cosmetic skin state, nothing here is
 * swallowed silently: both functions report what went wrong, and the caller decides how loudly.
 */
import { chooseReplacement, createInitialMissions, toSlots, type Rng } from "./logic";
import { getMission } from "./pool";
import { ACTIVE_MISSION_COUNT, type MissionSlot, type MissionsState } from "./types";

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
    | "newer-version"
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
  /**
   * True when the stored data was written by a newer version of the game (a rollback, or two
   * tabs on different releases). The returned state is only good for this session: the caller
   * must not save it, or the newer data is destroyed.
   */
  readonly saveBlocked: boolean;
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

/** Known, de-duplicated mission ids from a stored list; reports anything dropped. */
function readIdList(raw: unknown, name: string, issues: MissionsLoadIssue[]): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ code: "bad-completed-ids", detail: `${name} is not a list` });
    return [];
  }
  const ids = raw.filter((id): id is string => typeof id === "string" && getMission(id) !== undefined);
  if (ids.length !== raw.length) issues.push({ code: "bad-completed-ids", detail: `dropped ${name} that are not known missions` });
  return Array.from(new Set(ids));
}

/**
 * Turns whatever was parsed into a valid state, repairing field by field.
 * Unknown versions keep only what is safe to read in any shape (the id lists).
 */
function sanitize(parsed: unknown, rng: Rng, issues: MissionsLoadIssue[]): MissionsState {
  if (!isRecord(parsed)) {
    issues.push({ code: "not-an-object", detail: "stored missions are not an object" });
    return createInitialMissions(rng);
  }

  const knownVersion = parsed.version === 1;
  if (!knownVersion) {
    const newer = typeof parsed.version === "number" && parsed.version > 1;
    issues.push({ code: newer ? "newer-version" : "unknown-version", detail: `unsupported version ${JSON.stringify(parsed.version)}` });
  }

  let completedIds = readIdList(parsed.completedIds, "completedIds", issues);
  let skippedIds = readIdList(parsed.skippedIds, "skippedIds", issues);
  const rawCount = parsed.completedCount;
  const completedCount = typeof rawCount === "number" && Number.isInteger(rawCount) && rawCount >= completedIds.length
    ? rawCount
    : completedIds.length;
  const lastSettledRunId = typeof parsed.lastSettledRunId === "string" ? parsed.lastSettledRunId : null;

  // Slots: keep each valid one in place, then fill the holes, so one bad slot costs only itself
  const rawSlots = knownVersion && Array.isArray(parsed.active) ? parsed.active : [];
  if (knownVersion && !Array.isArray(parsed.active)) issues.push({ code: "bad-slot", detail: "active is not a list" });
  if (knownVersion && Array.isArray(parsed.active) && parsed.active.length !== ACTIVE_MISSION_COUNT) {
    issues.push({ code: "bad-slot", detail: `expected ${ACTIVE_MISSION_COUNT} slots, found ${parsed.active.length}` });
  }
  const active: (MissionSlot | undefined)[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < ACTIVE_MISSION_COUNT; i++) {
    const slot = readSlot(rawSlots[i]);
    if (slot && !seen.has(slot.id)) {
      active.push(slot);
      seen.add(slot.id);
    } else {
      if (knownVersion && i < rawSlots.length) issues.push({ code: "bad-slot", detail: `slot ${i} is invalid, unknown or a duplicate` });
      active.push(undefined);
    }
  }
  for (let i = 0; i < active.length; i++) {
    if (active[i]) continue;
    const others = active.filter((s): s is MissionSlot => s !== undefined);
    const next = chooseReplacement({ rng, keep: others, effective: others, completedIds, skippedIds, keepOut: [], completedCount });
    completedIds = [...next.completedIds];
    skippedIds = [...next.skippedIds];
    active[i] = next.slot;
  }
  return { version: 1, active: toSlots(active.filter((s): s is MissionSlot => s !== undefined)), completedIds, skippedIds, completedCount, lastSettledRunId };
}

/**
 * Loads the saved missions, or a fresh set on a first visit.
 * @param storage - Where to read from (`window.localStorage` in the app).
 * @param rng - Randomness for fresh or repaired slots.
 * @returns A valid state, the list of repairs and `saveBlocked`. A throwing storage gives a
 *   fresh state plus a `storage-unreadable` issue rather than an exception, so the game can
 *   always start.
 */
export function loadMissions(storage: MissionsStorage, rng: Rng): MissionsLoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(MISSIONS_STORAGE_KEY);
  } catch (error) {
    return {
      state: createInitialMissions(rng),
      issues: [{ code: "storage-unreadable", detail: error instanceof Error ? error.message : String(error) }],
      saveBlocked: false,
    };
  }
  if (raw === null) return { state: createInitialMissions(rng), issues: [], saveBlocked: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      state: createInitialMissions(rng),
      issues: [{ code: "corrupt-json", detail: error instanceof Error ? error.message : String(error) }],
      saveBlocked: false,
    };
  }
  const issues: MissionsLoadIssue[] = [];
  const state = sanitize(parsed, rng, issues);
  return { state, issues, saveBlocked: issues.some((i) => i.code === "newer-version") };
}

/**
 * Saves the missions. Honour `MissionsLoadResult.saveBlocked` by not calling this.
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
