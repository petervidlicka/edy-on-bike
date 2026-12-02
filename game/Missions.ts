/**
 * Public entry point of the missions system ("one more run" goals, evaluated from `RunStats`,
 * saved locally). Definitions live in `missions/pool.ts`, the pure operations in
 * `missions/logic.ts` and storage in `missions/persistence.ts`; the UI imports from here.
 */
export { MISSION_POOL, MISSION_TITLE_MAX, getMission, linksForMultiplier, measureMission, parseLandingKey } from "./missions/pool";
export type { LandingPart } from "./missions/pool";
export { completeRun, createInitialMissions, drawTier, progressFor, skipMission } from "./missions/logic";
export type { Rng, RunSettlement } from "./missions/logic";
export { MISSIONS_STORAGE_KEY, loadMissions, saveMissions } from "./missions/persistence";
export type { MissionsLoadIssue, MissionsLoadResult, MissionsSaveResult, MissionsStorage } from "./missions/persistence";
export { ACTIVE_MISSION_COUNT } from "./missions/types";
export type {
  MissionDefinition, MissionGroup, MissionMeasure, MissionScope, MissionSlot, MissionSlots, MissionsState, MissionTier,
} from "./missions/types";
