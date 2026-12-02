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

/**
 * Picks up to two highlight lines, most impressive first: a combo (x2 and up), the
 * furthest biome (only when the run left the starting one), tricks, grinds, big airs.
 * A run with none of those still gets a friendly line so the card is never blank.
 * @param stats - The finished run's stats.
 */
export function pickHighlights(stats: RunStats): string[] {
  const lines: string[] = [];
  if (stats.bestComboMultiplier >= 2) {
    lines.push(`×${formatMultiplier(stats.bestComboMultiplier)} combo · ${stats.bestComboLinks} links`);
  }
  if (stats.biomes.length > 1) {
    lines.push(`Reached ${biomeEnvironment(stats.biomes[stats.biomes.length - 1]).name}`);
  }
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

/** Relative luminance below which text on the sky should be light. */
const DARK_LUMINANCE = 0.4;

/**
 * Whether a `#rrggbb` colour is dark enough to need light text on top, so the night
 * biome's card stays legible.
 * @param hex - Six-digit hex colour.
 */
export function isDarkColor(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < DARK_LUMINANCE;
}
