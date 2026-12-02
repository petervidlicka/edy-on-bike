/**
 * The mission pool and how a mission is measured. Every mission is a row of data; the single
 * `measureMission` switch is the only evaluation code, so definitions cannot drift apart.
 * Every row has a hand-built proof in `Missions.test.ts` that it can be completed through the
 * real event stream.
 */
import { landingKey, type RunStats } from "../RunStats";
import { ObstacleType } from "../types";
import type { MissionDefinition, MissionMeasure } from "./types";

/** Longest allowed `title`, so every mission fits one line of the HUD and the pause menu. */
export const MISSION_TITLE_MAX = 32;

const SUPERMAN_BACKFLIP = landingKey([{ id: "superman", count: 1 }, { id: "backflip", count: 1 }]);
const NO_HANDER_FRONTFLIP = landingKey([{ id: "noHander", count: 1 }, { id: "frontflip", count: 1 }]);

/**
 * All missions, easiest first. Grind targets are limited to obstacles that are in the course
 * pools (bus stops and containers in the suburbs, chocolate bars in Dubai); biome goals follow
 * the fixed 60 s biome cycle (Dubai, Austria, Tokyo).
 */
export const MISSION_POOL: readonly MissionDefinition[] = [
  // Easy: one trick or a first taste of a mechanic
  { id: "backflip-1", title: "Land a backflip", tier: "easy", scope: "run", target: 1, group: "flip", measure: { kind: "trickCount", tricks: ["backflip"] } },
  { id: "frontflip-1", title: "Land a frontflip", tier: "easy", scope: "run", target: 1, group: "flip", measure: { kind: "trickCount", tricks: ["frontflip"] } },
  { id: "superman-1", title: "Land a Superman", tier: "easy", scope: "run", target: 1, group: "pose", measure: { kind: "trickCount", tricks: ["superman"] } },
  { id: "no-hander-1", title: "Land a No Hander", tier: "easy", scope: "run", target: 1, group: "pose", measure: { kind: "trickCount", tricks: ["noHander"] } },
  { id: "landings-10", title: "Land 10 tricks", tier: "easy", scope: "total", target: 10, group: "landings", measure: { kind: "landings" } },
  { id: "big-air-1", title: "Get big air", tier: "easy", scope: "run", target: 1, group: "bigAir", measure: { kind: "bigAirs" } },
  { id: "combo-links-2", title: "Chain 2 tricks in a row", tier: "easy", scope: "run", target: 2, group: "combo", measure: { kind: "comboLinks" } },
  { id: "score-300", title: "Score 300 in one run", tier: "easy", scope: "run", target: 300, group: "score", measure: { kind: "score" } },
  { id: "reach-dubai", title: "Reach Dubai", tier: "easy", scope: "run", target: 1, group: "biome", measure: { kind: "biome", biome: "dubai" } },

  // Medium: a skill to practise
  { id: "double-flip", title: "Land a double flip", tier: "medium", scope: "run", target: 2, group: "flip", measure: { kind: "trickBest", tricks: ["backflip", "frontflip"] } },
  { id: "superman-backflip", title: "Land a Superman Backflip", tier: "medium", scope: "run", target: 1, group: "poseFlip", measure: { kind: "landing", key: SUPERMAN_BACKFLIP } },
  { id: "no-hander-frontflip", title: "Land a No Hander Frontflip", tier: "medium", scope: "run", target: 1, group: "poseFlip", measure: { kind: "landing", key: NO_HANDER_FRONTFLIP } },
  { id: "combo-x3", title: "Reach a ×3 combo", tier: "medium", scope: "run", target: 3, group: "combo", measure: { kind: "comboMultiplier" } },
  { id: "grind-2", title: "Grind 2 obstacles in one run", tier: "medium", scope: "run", target: 2, group: "grind", measure: { kind: "grinds" } },
  { id: "grind-bus-stop", title: "Grind a bus stop", tier: "medium", scope: "run", target: 1, group: "grind", measure: { kind: "grinds", obstacles: [ObstacleType.BUS_STOP] } },
  { id: "grind-container", title: "Grind a shipping container", tier: "medium", scope: "run", target: 1, group: "grind", measure: { kind: "grinds", obstacles: [ObstacleType.SHIPPING_CONTAINER, ObstacleType.CONTAINER_WITH_RAMP] } },
  { id: "clean-5", title: "Land 5 clean tricks in one run", tier: "medium", scope: "run", target: 5, group: "clean", measure: { kind: "cleanLandings" } },
  { id: "rescue-1", title: "Survive a rescue", tier: "medium", scope: "run", target: 1, group: "rescue", measure: { kind: "revives" } },
  { id: "score-500", title: "Score 500 in one run", tier: "medium", scope: "run", target: 500, group: "score", measure: { kind: "score" } },
  { id: "landings-25", title: "Land 25 tricks", tier: "medium", scope: "total", target: 25, group: "landings", measure: { kind: "landings" } },

  // Hard: mastery or a long run
  { id: "triple-flip", title: "Land a triple flip", tier: "hard", scope: "run", target: 3, group: "flip", measure: { kind: "trickBest", tricks: ["backflip", "frontflip"] } },
  { id: "combo-x4", title: "Reach a ×4 combo", tier: "hard", scope: "run", target: 4, group: "combo", measure: { kind: "comboMultiplier" } },
  { id: "combo-links-8", title: "Chain 8 tricks in a row", tier: "hard", scope: "run", target: 8, group: "combo", measure: { kind: "comboLinks" } },
  { id: "grind-chocolate", title: "Grind a Dubai chocolate bar", tier: "hard", scope: "run", target: 1, group: "grind", measure: { kind: "grinds", obstacles: [ObstacleType.DUBAI_CHOCOLATE] } },
  { id: "grind-total-10", title: "Grind 10 obstacles", tier: "hard", scope: "total", target: 10, group: "grind", measure: { kind: "grinds" } },
  { id: "reach-austria", title: "Reach Austria", tier: "hard", scope: "run", target: 1, group: "biome", measure: { kind: "biome", biome: "austria" } },
  { id: "reach-tokyo", title: "Reach Tokyo", tier: "hard", scope: "run", target: 1, group: "biome", measure: { kind: "biome", biome: "tokyo" } },
  { id: "score-1000", title: "Score 1000 in one run", tier: "hard", scope: "run", target: 1000, group: "score", measure: { kind: "score" } },
];

const POOL_BY_ID: ReadonlyMap<string, MissionDefinition> = new Map(MISSION_POOL.map((m) => [m.id, m]));

/** @returns The mission with this id, or undefined for an id a later release removed. */
export function getMission(id: string): MissionDefinition | undefined {
  return POOL_BY_ID.get(id);
}

/**
 * What one run contributes to a mission, unclamped. Pure and allocation-free, because the HUD
 * may ask on every game event. Every kind only grows as the run goes on, so a mission that
 * reads as done mid-run still reads as done on the final stats, even after a crash.
 * @param measure - The mission's measure.
 * @param stats - The run's stats so far.
 * @param score - The run's score so far (only the `score` kind reads it).
 */
export function measureMission(measure: MissionMeasure, stats: RunStats, score: number): number {
  switch (measure.kind) {
    case "trickCount": {
      let sum = 0;
      for (const id of measure.tricks) sum += stats.tricks[id]?.total ?? 0;
      return sum;
    }
    case "trickBest": {
      let best = 0;
      for (const id of measure.tricks) best = Math.max(best, stats.tricks[id]?.bestCount ?? 0);
      return best;
    }
    case "landing": {
      const tally = stats.landings[measure.key];
      return tally ? tally.clean + tally.sketchy : 0;
    }
    case "landings": {
      let sum = 0;
      for (const key in stats.landings) sum += stats.landings[key].clean + stats.landings[key].sketchy;
      return sum;
    }
    case "cleanLandings": {
      let sum = 0;
      for (const key in stats.landings) sum += stats.landings[key].clean;
      return sum;
    }
    case "comboMultiplier":
      // A fresh run's multiplier is 1 without any trick landed; report 0 until a chain exists
      return stats.bestComboLinks > 0 ? stats.bestComboMultiplier : 0;
    case "comboLinks":
      return stats.bestComboLinks;
    case "bigAirs":
      return stats.bigAirs;
    case "grinds": {
      if (!measure.obstacles) return stats.grinds.total;
      let sum = 0;
      for (const type of measure.obstacles) sum += stats.grinds.byObstacle[type] ?? 0;
      return sum;
    }
    case "biome":
      return stats.biomes.includes(measure.biome) ? 1 : 0;
    case "revives":
      return stats.revives;
    case "score":
      return score;
  }
}
