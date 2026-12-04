/**
 * The mission pool and how a mission is measured. Every mission is a row of data; the single
 * `measureMission` switch is the only evaluation code, so definitions cannot drift apart.
 * Every row has a hand-built proof in `Missions.test.ts` that it can be completed through the
 * real event stream.
 */
import { multiplierForLinks } from "../ComboChain";
import type { RunStats, TallyTrickId } from "../RunStats";
import { ObstacleType } from "../types";
import type { MissionDefinition, MissionMeasure } from "./types";

/** Longest allowed `title`, so every mission fits one line of the HUD and the pause menu. */
export const MISSION_TITLE_MAX = 32;

/**
 * Fewest links in one chain that reach `multiplier`, derived from the chain rules so the
 * numbers cannot drift if `COMBO_STEP` changes (x3 is 5 links, x4 is 7 at the time of writing).
 * @throws If no chain length reaches the multiplier (it is above the chain's cap).
 */
export function linksForMultiplier(multiplier: number): number {
  for (let links = 1; links <= 1000; links++) if (multiplierForLinks(links) >= multiplier) return links;
  throw new Error(`No chain reaches a x${multiplier} multiplier`);
}

const SUPERMAN_BACKFLIP = [{ id: "superman", count: 1 }, { id: "backflip", count: 1 }] as const;
const NO_HANDER_FRONTFLIP = [{ id: "noHander", count: 1 }, { id: "frontflip", count: 1 }] as const;

/**
 * All missions, easiest first. Grind targets are limited to obstacles that are in the course
 * pools (bus stops and containers in the suburbs, chocolate bars in Dubai). Biome goals follow
 * the fixed 60 s biome cycle (Dubai, Austria, Tokyo). Score goals are tiered by what distance
 * alone pays (about 300 at 20 s, 1500 at 81 s, 4000 at 193 s), since tricks only add to it.
 */
export const MISSION_POOL: readonly MissionDefinition[] = [
  // Easy: one trick or a first taste of a mechanic
  { id: "backflip-1", title: "Land a backflip", tier: "easy", scope: "run", target: 1, group: "flip", measure: { kind: "trickCount", tricks: ["backflip"] } },
  { id: "frontflip-1", title: "Land a frontflip", tier: "easy", scope: "run", target: 1, group: "flip", measure: { kind: "trickCount", tricks: ["frontflip"] } },
  { id: "superman-1", title: "Land a Superman", tier: "easy", scope: "run", target: 1, group: "pose", measure: { kind: "trickCount", tricks: ["superman"] } },
  { id: "no-hander-1", title: "Land a No Hander", tier: "easy", scope: "run", target: 1, group: "pose", measure: { kind: "trickCount", tricks: ["noHander"] } },
  { id: "landings-10", title: "Land 10 air tricks", tier: "easy", scope: "total", target: 10, group: "landings", measure: { kind: "landings" } },
  { id: "big-air-1", title: "Get big air off a ramp", tier: "easy", scope: "run", target: 1, group: "bigAir", measure: { kind: "bigAirs" } },
  { id: "combo-links-2", title: "Chain 2 tricks in a row", tier: "easy", scope: "run", target: 2, group: "combo", measure: { kind: "comboLinks" } },
  { id: "score-300", title: "Score 300 in one run", tier: "easy", scope: "run", target: 300, group: "score", measure: { kind: "score" } },

  // Medium: a skill to practise
  { id: "reach-dubai", title: "Reach Dubai", tier: "medium", scope: "run", target: 1, group: "biome", measure: { kind: "biome", biome: "dubai" } },
  { id: "double-flip", title: "Land a double flip", tier: "medium", scope: "run", target: 2, group: "flip", measure: { kind: "trickBest", tricks: ["backflip", "frontflip"] } },
  { id: "superman-backflip", title: "Land a Superman Backflip", tier: "medium", scope: "run", target: 1, group: "poseFlip", measure: { kind: "landingHas", parts: SUPERMAN_BACKFLIP } },
  { id: "no-hander-frontflip", title: "Land a No Hander Frontflip", tier: "medium", scope: "run", target: 1, group: "poseFlip", measure: { kind: "landingHas", parts: NO_HANDER_FRONTFLIP } },
  { id: "combo-x3", title: "Reach a ×3 combo", tier: "medium", scope: "run", target: linksForMultiplier(3), group: "combo", measure: { kind: "comboLinks" } },
  { id: "grind-2", title: "Grind 2 obstacles in one run", tier: "medium", scope: "run", target: 2, group: "grind", measure: { kind: "grinds" } },
  { id: "grind-bus-stop", title: "Grind a bus stop", tier: "medium", scope: "run", target: 1, group: "grind", measure: { kind: "grinds", obstacles: [ObstacleType.BUS_STOP] } },
  { id: "grind-container", title: "Grind a shipping container", tier: "medium", scope: "run", target: 1, group: "grind", measure: { kind: "grinds", obstacles: [ObstacleType.SHIPPING_CONTAINER, ObstacleType.CONTAINER_WITH_RAMP] } },
  { id: "clean-5", title: "Land 5 clean tricks in one run", tier: "medium", scope: "run", target: 5, group: "clean", measure: { kind: "cleanLandings" } },
  { id: "variety-3", title: "Land 3 different tricks", tier: "medium", scope: "run", target: 3, group: "variety", measure: { kind: "distinctTricks" } },
  { id: "score-1500", title: "Score 1500 in one run", tier: "medium", scope: "run", target: 1500, group: "score", measure: { kind: "score" } },
  { id: "landings-25", title: "Land 25 air tricks", tier: "medium", scope: "total", target: 25, group: "landings", measure: { kind: "landings" } },

  // Hard: mastery or a long run
  { id: "triple-flip", title: "Land a triple flip", tier: "hard", scope: "run", target: 3, group: "flip", measure: { kind: "trickBest", tricks: ["backflip", "frontflip"] } },
  { id: "combo-x4", title: "Reach a ×4 combo", tier: "hard", scope: "run", target: linksForMultiplier(4), group: "combo", measure: { kind: "comboLinks" } },
  { id: "combo-links-12", title: "Chain 12 tricks in a row", tier: "hard", scope: "run", target: 12, group: "combo", measure: { kind: "comboLinks" } },
  { id: "grind-chocolate", title: "Grind a Dubai chocolate bar", tier: "hard", scope: "run", target: 1, group: "grind", measure: { kind: "grinds", obstacles: [ObstacleType.DUBAI_CHOCOLATE] } },
  { id: "grind-total-10", title: "Grind 10 obstacles", tier: "hard", scope: "total", target: 10, group: "grind", measure: { kind: "grinds" } },
  { id: "reach-austria", title: "Reach Austria", tier: "hard", scope: "run", target: 1, group: "biome", measure: { kind: "biome", biome: "austria" } },
  { id: "reach-tokyo", title: "Reach Tokyo", tier: "hard", scope: "run", target: 1, group: "biome", measure: { kind: "biome", biome: "tokyo" } },
  { id: "score-4000", title: "Score 4000 in one run", tier: "hard", scope: "run", target: 4000, group: "score", measure: { kind: "score" } },
];

/** One trick of a landing and how often it was completed in it. */
export interface LandingPart {
  readonly id: TallyTrickId;
  readonly count: number;
}

const parsedKeys = new Map<string, readonly LandingPart[]>();

/**
 * Inverse of `landingKey` ("backflip:2+superman:1" gives two parts). Memoised, since the set of
 * trick combinations is small and progress is asked for on every game event.
 * @example parseLandingKey("backflip:2+superman:1") // [{ id: "backflip", count: 2 }, { id: "superman", count: 1 }]
 */
export function parseLandingKey(key: string): readonly LandingPart[] {
  const cached = parsedKeys.get(key);
  if (cached) return cached;
  const parts = key.split("+").map((piece): LandingPart => {
    const [id, count] = piece.split(":");
    return { id: id as TallyTrickId, count: Number(count) };
  });
  parsedKeys.set(key, parts);
  return parts;
}

/** Whether a landing has every wanted part with at least the wanted count. */
function landingContains(landing: readonly LandingPart[], wanted: readonly LandingPart[]): boolean {
  return wanted.every((w) => landing.some((p) => p.id === w.id && p.count >= w.count));
}

const POOL_BY_ID: ReadonlyMap<string, MissionDefinition> = new Map(MISSION_POOL.map((m) => [m.id, m]));

/** @returns The mission with this id, or undefined for an id a later release removed. */
export function getMission(id: string): MissionDefinition | undefined {
  return POOL_BY_ID.get(id);
}

/**
 * What one run contributes to a mission, unclamped. Pure, and cheap because the HUD may ask on
 * every game event. Every kind only grows as the run goes on, so a mission that reads as done
 * mid-run still reads as done on the final stats, even after a crash.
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
    case "landingHas": {
      let sum = 0;
      for (const key in stats.landings) {
        if (!landingContains(parseLandingKey(key), measure.parts)) continue;
        sum += stats.landings[key].clean + stats.landings[key].sketchy;
      }
      return sum;
    }
    case "distinctTricks": {
      let distinct = 0;
      for (const id in stats.tricks) if ((stats.tricks[id as TallyTrickId]?.total ?? 0) >= 1) distinct++;
      return distinct;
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
    case "score":
      return score;
  }
}
