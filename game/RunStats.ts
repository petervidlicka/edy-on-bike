/**
 * Facts about the current run ("landed a backflip", "reached a x3 combo", "reached Dubai"),
 * folded from the game event stream. Groundwork for missions, challenge unlocks and the
 * run card: they ask questions of a finished or running run instead of each re-watching
 * events. Pure and immutable (no DOM, no storage, no Set/Map), so the shape is plain JSON
 * and later features can persist what they derive from it. Every field is readonly, so the
 * engine's getter cannot hand out something a consumer could mutate.
 */
import type { BiomeId } from "./environments/types";
import type { CrashVariantId } from "./crashes/types";
import type { GameEvent, TrickId, TrickPart } from "./events";
import type { ObstacleType } from "./types";

/** Whether the run is played alone or in a multiplayer race (missions can exclude the latter). */
export type RunMode = "single" | "multiplayer";

/** What the engine knows about the run when it starts or resets one. */
export interface RunContext {
  /** The biome the run is in right now; no event announces the starting one. */
  readonly biome: BiomeId;
  readonly mode: RunMode;
}

/** A trick that can be tallied: everything except grinds, which live under `grinds`. */
export type TallyTrickId = Exclude<TrickId, "grind">;

/** How often one trick was landed in a run. */
export interface TrickTally {
  /** Total completions across clean landings (a "Double" counts 2). */
  readonly clean: number;
  /** Total completions across sketchy landings. */
  readonly sketchy: number;
  /** clean + sketchy. */
  readonly total: number;
  /** Largest completion count in one landing (3 for a Triple Backflip). */
  readonly bestCount: number;
}

/** How many landings of one trick combination were clean and sketchy. */
export interface LandingTally {
  readonly clean: number;
  readonly sketchy: number;
}

/** Plain-JSON, deeply read-only facts about one run. */
export interface RunStats {
  /** False when the run can't go on the public leaderboard (debug course, IDDQD, biome skip), also if that happened mid-run. */
  readonly ranked: boolean;
  readonly mode: RunMode;
  /** Per trick id; absent until that trick has been landed. Grinds are not tricks here. */
  readonly tricks: Readonly<Partial<Record<TallyTrickId, TrickTally>>>;
  /**
   * Landings by exact combination, keyed with `landingKey` ("backflip:2+superman:1"), so a
   * double backflip differs from two single ones and "superman + backflip" from
   * "superman + double backflip". Grind-only landings are not included.
   */
  readonly landings: Readonly<Record<string, LandingTally>>;
  /** Highest chain multiplier reached (grind links count towards the chain). */
  readonly bestComboMultiplier: number;
  /** Most links in a single chain. */
  readonly bestComboLinks: number;
  /**
   * Most points a finished chain paid in total, over chains of 2+ links (the "x3 - 5 tricks
   * - +640" total). Points are paid link by link, so a chain that ended in a crash or a sketchy
   * landing reports what it had already paid; the crash just pays no extra cash-in.
   */
  readonly bestComboPoints: number;
  /** Most points paid for one air-trick landing (after the multiplier); grind payouts are excluded. */
  readonly bestLandingPoints: number;
  /** Big-air jumps (camera zoom-out) in the run. */
  readonly bigAirs: number;
  /** Rides along rideable obstacles that scored, in total and per obstacle type. */
  readonly grinds: { readonly total: number; readonly byObstacle: Readonly<Partial<Record<ObstacleType, number>>> };
  /**
   * Biomes reached, in order, starting with the one the run began in. "Reached" means the
   * transition began (`biomeChanged`, when the voice announces it); the obstacle pool only
   * switches at 50% of the transition, so the new biome's obstacles come a little later.
   */
  readonly biomes: readonly BiomeId[];
  /** Crashes, in total and by crash animation (a revive does not undo them). */
  readonly crashes: { readonly total: number; readonly byVariant: Readonly<Partial<Record<CrashVariantId, number>>> };
  /** Ambulance revives used. */
  readonly revives: number;
}

/**
 * Stable key for one landing's trick combination: parts sorted by id, each as `id:count`,
 * joined by "+". Mission definitions build keys with this so they match `RunStats.landings`.
 * @example landingKey([{ id: "superman", count: 1 }, { id: "backflip", count: 2 }]) // "backflip:2+superman:1"
 */
export function landingKey(tricks: readonly TrickPart[]): string {
  const counts = new Map<TrickId, number>();
  for (const t of tricks) counts.set(t.id, (counts.get(t.id) ?? 0) + t.count);
  return Array.from(counts.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, count]) => `${id}:${count}`)
    .join("+");
}

/**
 * Fresh stats for a new run.
 * @param startBiome - The biome the run begins in; no event announces it, so the engine passes it.
 * @param mode - Single player or multiplayer.
 * @param ranked - Whether the run counts for the leaderboard.
 */
export function createRunStats(startBiome: BiomeId, mode: RunMode = "single", ranked = true): RunStats {
  return {
    ranked,
    mode,
    tricks: {},
    landings: {},
    bestComboMultiplier: 1,
    bestComboLinks: 0,
    bestComboPoints: 0,
    bestLandingPoints: 0,
    bigAirs: 0,
    grinds: { total: 0, byObstacle: {} },
    biomes: [startBiome],
    crashes: { total: 0, byVariant: {} },
    revives: 0,
  };
}

/**
 * Marks the run as no longer leaderboard-eligible (IDDQD typed mid-run, debug biome skip).
 * Needed because `runStart.ranked` is decided once, when the run starts.
 */
export function markUnranked(stats: RunStats): RunStats {
  return stats.ranked ? { ...stats, ranked: false } : stats;
}

function bump<K extends string>(counts: Readonly<Partial<Record<K, number>>>, key: K): Partial<Record<K, number>> {
  return { ...counts, [key]: (counts[key] ?? 0) + 1 };
}

/**
 * Folds one game event into the stats without mutating them. Unknown event types return the
 * stats unchanged, so new variants added to `GameEvent` need no change here.
 * @param stats - Stats so far.
 * @param event - The event just emitted.
 * @param context - The engine's current biome and mode; only `runStart` uses it, since it resets the stats.
 * @returns The new stats (the same object when the event changes nothing).
 */
export function applyGameEvent(stats: RunStats, event: GameEvent, context: RunContext): RunStats {
  switch (event.type) {
    case "runStart":
      return createRunStats(context.biome, context.mode, event.ranked);
    case "trickLanded": {
      const next = { ...stats, bestComboMultiplier: Math.max(stats.bestComboMultiplier, event.multiplier) };
      // Grinds are counted under `grinds` (grindEnded); a grind link only feeds the combo stats
      const parts = event.tricks.filter((t): t is { id: TallyTrickId; count: number } => t.id !== "grind");
      if (parts.length === 0) return next;
      const tricks: Partial<Record<TallyTrickId, TrickTally>> = { ...stats.tricks };
      for (const part of parts) {
        const prev = tricks[part.id] ?? { clean: 0, sketchy: 0, total: 0, bestCount: 0 };
        tricks[part.id] = {
          clean: prev.clean + (event.sketchy ? 0 : part.count),
          sketchy: prev.sketchy + (event.sketchy ? part.count : 0),
          total: prev.total + part.count,
          bestCount: Math.max(prev.bestCount, part.count),
        };
      }
      const key = landingKey(parts);
      const prevLanding = stats.landings[key] ?? { clean: 0, sketchy: 0 };
      return {
        ...next,
        tricks,
        landings: {
          ...stats.landings,
          [key]: { clean: prevLanding.clean + (event.sketchy ? 0 : 1), sketchy: prevLanding.sketchy + (event.sketchy ? 1 : 0) },
        },
        bestLandingPoints: Math.max(stats.bestLandingPoints, event.points),
      };
    }
    case "comboChanged":
      return {
        ...stats,
        bestComboMultiplier: Math.max(stats.bestComboMultiplier, event.multiplier),
        bestComboLinks: Math.max(stats.bestComboLinks, event.links),
      };
    case "comboEnded":
      return { ...stats, bestComboPoints: Math.max(stats.bestComboPoints, event.total) };
    case "grindEnded":
      return { ...stats, grinds: { total: stats.grinds.total + 1, byObstacle: bump(stats.grinds.byObstacle, event.obstacle) } };
    case "bigAir":
      return { ...stats, bigAirs: stats.bigAirs + 1 };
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
