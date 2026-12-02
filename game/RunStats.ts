/**
 * Facts about the current run ("landed a backflip", "reached a x3 combo", "reached Dubai"),
 * folded from the game event stream. Groundwork for missions, challenge unlocks and the
 * run card: they ask questions of a finished or running run instead of each re-watching
 * events. Pure and immutable (no DOM, no storage, no Set/Map), so the shape is plain JSON
 * and later features can persist what they derive from it.
 */
import type { BiomeId } from "./environments/types";
import type { GameEvent, TrickId } from "./events";

/** How often one trick was landed in a run. `total` respects landing counts ("Double" = 2). */
export interface TrickTally {
  /** Total completions across clean landings. */
  clean: number;
  /** Total completions across sketchy landings. */
  sketchy: number;
  /** clean + sketchy. */
  total: number;
}

/** Plain-JSON facts about one run. */
export interface RunStats {
  /** False when the run can't go on the public leaderboard. */
  ranked: boolean;
  /** Per trick id; absent until that trick has been landed. */
  tricks: Partial<Record<TrickId, TrickTally>>;
  /**
   * Distinct trick sets landed together in one jump, as sorted ids joined by "+"
   * (for example "backflip+superman"). Single tricks appear too ("backflip").
   */
  landings: string[];
  /** Highest chain multiplier reached. */
  bestComboMultiplier: number;
  /** Most links in a single chain. */
  bestComboLinks: number;
  /** Most points paid for one landing (after the chain multiplier). */
  bestLandingPoints: number;
  /** Rides along rideable obstacles that scored. */
  grinds: { total: number; byObstacle: Record<string, number> };
  /** Biomes reached, in order, starting with the one the run began in. */
  biomes: BiomeId[];
  /** Crashes, in total and by crash animation (a revive does not undo them). */
  crashes: { total: number; byVariant: Record<string, number> };
  /** Ambulance revives used. */
  revives: number;
}

/**
 * Key for the set of tricks in one landing, order-independent.
 * @example landingKey([{ id: "superman" }, { id: "backflip" }]) // "backflip+superman"
 */
export function landingKey(tricks: readonly { id: TrickId }[]): string {
  return Array.from(new Set(tricks.map((t) => t.id))).sort().join("+");
}

/**
 * Fresh stats for a new run.
 * @param startBiome - The biome the run begins in; no event announces it, so the engine passes it.
 * @param ranked - Whether the run counts for the leaderboard.
 */
export function createRunStats(startBiome: BiomeId, ranked = true): RunStats {
  return {
    ranked,
    tricks: {},
    landings: [],
    bestComboMultiplier: 1,
    bestComboLinks: 0,
    bestLandingPoints: 0,
    grinds: { total: 0, byObstacle: {} },
    biomes: [startBiome],
    crashes: { total: 0, byVariant: {} },
    revives: 0,
  };
}

function bump(counts: Record<string, number>, key: string): Record<string, number> {
  return { ...counts, [key]: (counts[key] ?? 0) + 1 };
}

/**
 * Folds one game event into the stats without mutating them. Unknown event types return the
 * stats unchanged, so new variants added to `GameEvent` need no change here.
 * @param stats - Stats so far.
 * @param event - The event just emitted.
 * @param currentBiome - The biome the engine is in right now; only used by `runStart`, which
 *   resets the stats and so needs the starting biome.
 * @returns The new stats (the same object when the event changes nothing).
 */
export function applyGameEvent(stats: RunStats, event: GameEvent, currentBiome: BiomeId): RunStats {
  switch (event.type) {
    case "runStart":
      return createRunStats(currentBiome, event.ranked);
    case "trickLanded": {
      const tricks = { ...stats.tricks };
      for (const part of event.tricks) {
        const prev = tricks[part.id] ?? { clean: 0, sketchy: 0, total: 0 };
        tricks[part.id] = {
          clean: prev.clean + (event.sketchy ? 0 : part.count),
          sketchy: prev.sketchy + (event.sketchy ? part.count : 0),
          total: prev.total + part.count,
        };
      }
      const key = landingKey(event.tricks);
      return {
        ...stats,
        tricks,
        landings: key === "" || stats.landings.includes(key) ? stats.landings : [...stats.landings, key],
        bestComboMultiplier: Math.max(stats.bestComboMultiplier, event.multiplier),
        bestLandingPoints: Math.max(stats.bestLandingPoints, event.points),
      };
    }
    case "comboChanged":
      return {
        ...stats,
        bestComboMultiplier: Math.max(stats.bestComboMultiplier, event.multiplier),
        bestComboLinks: Math.max(stats.bestComboLinks, event.links),
      };
    case "grindEnded":
      return { ...stats, grinds: { total: stats.grinds.total + 1, byObstacle: bump(stats.grinds.byObstacle, event.obstacle) } };
    case "biomeChanged":
      return stats.biomes[stats.biomes.length - 1] === event.biome ? stats : { ...stats, biomes: [...stats.biomes, event.biome] };
    case "crash":
      return { ...stats, crashes: { total: stats.crashes.total + 1, byVariant: bump(stats.crashes.byVariant, event.variant) } };
    case "revive":
      return { ...stats, revives: stats.revives + 1 };
    default:
      return stats;
  }
}
