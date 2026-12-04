/**
 * Content of the shareable run card, decided without any canvas: which numbers and
 * highlight lines a finished run earns, plus the text that travels with the image. Kept
 * pure so the choices (badge rule, highlight priority, fallbacks) are unit-tested and the
 * renderer only has to lay the result out.
 */
import type { BiomeId, EnvironmentDefinition } from "@/game/environments/types";
import { SUBURBAN_ENVIRONMENT } from "@/game/environments/suburban";
import { DUBAI_ENVIRONMENT } from "@/game/environments/dubai";
import { AUSTRIA_ENVIRONMENT } from "@/game/environments/austria";
import { TOKYO_ENVIRONMENT } from "@/game/environments/tokyo";
import type { RunStats } from "@/game/RunStats";
import type { SkinDefinition } from "@/game/types";
import { formatScore } from "@/components/ui/tokens";
import { SITE_ORIGIN } from "./inviteLink";

/** Everything the card is built from. */
export interface RunCardInput {
  score: number;
  /** Saved best including this run (same value the game-over header receives). */
  bestScore: number;
  skin: SkinDefinition;
  runStats: RunStats;
}

/** What the renderer draws, and the text for the share sheet. */
export interface RunCardContent {
  /** Zero-padded like the in-game score. */
  scoreText: string;
  /** "New personal best" when it applies, else null. */
  badge: string | null;
  /** One or two short lines about the run; never empty. */
  highlights: string[];
  skinName: string;
  /** The furthest biome reached; themes the card's sky. */
  biome: BiomeId;
  /** Shown on the card so a screenshot still points people to the game. */
  siteLabel: string;
  shareTitle: string;
  shareText: string;
  shareUrl: string;
}

const ENVIRONMENTS: Record<BiomeId, EnvironmentDefinition> = {
  suburban: SUBURBAN_ENVIRONMENT,
  dubai: DUBAI_ENVIRONMENT,
  austria: AUSTRIA_ENVIRONMENT,
  tokyo: TOKYO_ENVIRONMENT,
};

/**
 * @param biome - A biome id.
 * @returns Its environment definition (display name and palette), for the card's theme and text.
 */
export function biomeEnvironment(biome: BiomeId): EnvironmentDefinition {
  return ENVIRONMENTS[biome];
}

/**
 * The game-over header's rule for "New personal best", shared so the card never
 * disagrees with the screen it was shared from.
 * @param score - This run's score.
 * @param bestScore - Saved best including this run.
 */
export function isNewPersonalBest(score: number, bestScore: number): boolean {
  return score > 0 && score >= bestScore;
}

/** "3" for whole multipliers, "2.5" for halves; avoids "3.0". */
function formatMultiplier(multiplier: number): string {
  return String(Math.round(multiplier * 10) / 10);
}

function totalTricks(stats: RunStats): number {
  return Object.values(stats.tricks).reduce((sum, tally) => sum + (tally?.total ?? 0), 0);
}

/** Biomes in one lap of the game's cycle; `RunStats.biomes` appends on every change, so it grows past this on long runs. */
const BIOME_COUNT = Object.keys(ENVIRONMENTS).length;

/**
 * "Reached Dubai" while the run is still on its first lap of the biome cycle; once it has
 * lapped back, "Lap 2 · Suburbs" (naming the biome alone would claim the run only
 * reached the first one). Null when the run never left its starting biome.
 */
function biomeHighlight(biomes: readonly BiomeId[]): string | null {
  if (biomes.length <= 1) return null;
  const name = biomeEnvironment(biomes[biomes.length - 1]).name;
  return biomes.length > BIOME_COUNT ? `Lap ${Math.ceil(biomes.length / BIOME_COUNT)} · ${name}` : `Reached ${name}`;
}

/**
 * Picks up to two highlight lines, most impressive first: a combo (x2 and up), how far
 * round the biomes the run got (only when it left the starting one), tricks, grinds, big airs.
 * A run with none of those still gets a friendly line so the card is never blank.
 * @param stats - The finished run's stats.
 */
export function pickHighlights(stats: RunStats): string[] {
  const lines: string[] = [];
  if (stats.bestComboMultiplier >= 2) {
    lines.push(`×${formatMultiplier(stats.bestComboMultiplier)} combo · ${stats.bestComboLinks} links`);
  }
  const biomeLine = biomeHighlight(stats.biomes);
  if (biomeLine) lines.push(biomeLine);
  const tricks = totalTricks(stats);
  if (tricks > 0) lines.push(tricks === 1 ? "1 trick landed" : `${tricks} tricks landed`);
  if (stats.grinds.total > 0) lines.push(stats.grinds.total === 1 ? "1 grind" : `${stats.grinds.total} grinds`);
  if (stats.bigAirs > 0) lines.push(stats.bigAirs === 1 ? "1 big air" : `${stats.bigAirs} big airs`);
  return lines.length > 0 ? lines.slice(0, 2) : ["Just getting started"];
}

/**
 * @param input - The run's score, best, skin and stats.
 * @returns Card text and share text for that run.
 * @example
 * const content = buildRunCard({ score: 420, bestScore: 900, skin, runStats: engine.getRunStats() });
 */
export function buildRunCard({ score, bestScore, skin, runStats }: RunCardInput): RunCardContent {
  const newBest = isNewPersonalBest(score, bestScore);
  const biome = runStats.biomes[runStats.biomes.length - 1] ?? "suburban";
  return {
    scoreText: formatScore(score),
    badge: newBest ? "New personal best" : null,
    highlights: pickHighlights(runStats),
    skinName: skin.name,
    biome,
    siteLabel: SITE_ORIGIN.replace(/^https?:\/\//, ""),
    shareTitle: "Edy on Bike",
    shareText: newBest
      ? `I just set a new personal best of ${score} in Edy on Bike! Can you beat it?`
      : `I scored ${score} in Edy on Bike! Can you beat it?`,
    shareUrl: SITE_ORIGIN,
  };
}

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/**
 * WCAG contrast ratio between two `#rrggbb` colours (1 to 21).
 * @param a - First colour.
 * @param b - Second colour.
 */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text colours the card may use. */
const INK_CANDIDATES = ["#ffffff", "#27435E", "#0f172a"] as const;

/**
 * The text colour with the best contrast against the weaker of the sky's two gradient
 * ends, since the text sits across the whole gradient.
 * @param sky - Gradient top colour.
 * @param skyBottom - Gradient bottom colour.
 */
export function pickInk(sky: string, skyBottom: string): string {
  const worst = (ink: string) => Math.min(contrastRatio(ink, sky), contrastRatio(ink, skyBottom));
  return INK_CANDIDATES.reduce((best, ink) => (worst(ink) > worst(best) ? ink : best));
}
