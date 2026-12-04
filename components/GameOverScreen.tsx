"use client";

/**
 * Game-over overlay. Aims for one press from crash to next run: the leaderboard is
 * fetched immediately, and only a run that would make the board is asked for a name.
 * Views: summary (default) · form (qualifying / manual save) · leaderboard (on request).
 */
import { useState, useCallback, type ReactNode } from "react";
import { LeaderboardForm } from "./LeaderboardForm";
import { GameOverHeader } from "./GameOverHeader";
import { GameOverSummary } from "./GameOverSummary";
import { GameOverLeaderboard } from "./GameOverLeaderboard";
import { GameOverLinkButton } from "./GameOverLinkButton";
import { GameOverShareButton } from "./GameOverShareButton";
import type { RunStats } from "@/game/RunStats";
import type { SkinDefinition } from "@/game/types";
import { LEADERBOARD_SIZE, scoreQualifies } from "@/lib/leaderboardConfig";
import { useGameOverLeaderboard } from "@/hooks/useGameOverLeaderboard";
import { useInputLockout, GAME_OVER_LOCKOUT_MS } from "@/hooks/useInputLockout";
import { GlassPanel } from "./ui/GlassPanel";
import { badgeNeutral, badgeWarn, font } from "./ui/tokens";

interface GameOverScreenProps {
  score: number;
  bestScore: number;
  /** The bike ridden: its name goes on the leaderboard entry, its art on the shareable run card. */
  skin: SkinDefinition;
  /** The finished run's facts for the run card; null until the engine reports them. */
  runStats: RunStats | null;
  /** Saved best before this run (for the unlock progress animation). */
  previousBest: number;
  cheatUnlocked: boolean;
  /**
   * The run's leaderboard ticket (resolves to null if registering it failed), or null for a
   * run that can't be ranked (debug course, cheat code): those get no save option.
   */
  runTicket: Promise<string | null> | null;
  /**
   * Builds the missions block, composed by the screen. Called for the summary and form views
   * (the denser form gets a one-line version) with the input lockout, so Skip can respect it.
   */
  renderMissions?: (context: { view: "summary" | "form"; locked: boolean }) => ReactNode;
  /** Starts a new run immediately. */
  onRestart: () => void;
  /** Returns to the start screen (bike picker, multiplayer link). */
  onHome: () => void;
}

type View = "summary" | "form" | "leaderboard";

/** Longest the screen waits for the leaderboard before settling on the one-tap replay layout. */
const LEADERBOARD_FETCH_GRACE_MS = 1500;

/**
 * @param props - Run result, saved best, skin info and the restart / home actions.
 * @example
 * <GameOverScreen score={420} bestScore={900} skin={skin} runStats={runStats} runTicket={ticket} onRestart={restart} onHome={home} />
 */
export function GameOverScreen({
  score, bestScore, skin, runStats, previousBest, cheatUnlocked, runTicket, renderMissions, onRestart, onHome,
}: GameOverScreenProps) {
  const board = useGameOverLeaderboard();
  const lockoutActive = useInputLockout(GAME_OVER_LOCKOUT_MS);
  // Give a slow leaderboard fetch a little longer, so the layout doesn't flip under the player's finger
  const fetchGraceActive = useInputLockout(LEADERBOARD_FETCH_GRACE_MS);
  const locked = lockoutActive || (board.status === "loading" && fetchGraceActive);
  /** An explicit choice by the player; until then the view follows whether the score qualifies. */
  const [chosenView, setChosenView] = useState<View | null>(null);
  const [saved, setSaved] = useState<{ name: string; score: number } | null>(null);

  const ranked = runTicket !== null;
  const qualifies = ranked && board.status === "ready" && scoreQualifies(score, board.entries);
  const view: View = chosenView ?? (qualifies ? "form" : "summary");

  // Freeze the layout once input unlocks; a fetch landing later must not swap the screen
  // (adjusting state during render, React's pattern for state derived from a transition)
  if (!locked && chosenView === null) setChosenView(qualifies ? "form" : "summary");

  // Depends on the stable reload function, not the board object, which is new every render
  const reloadBoard = board.reload;
  const handleSaved = useCallback(
    async (name: string) => {
      setSaved({ name, score });
      await reloadBoard();
      setChosenView("leaderboard");
    },
    [reloadBoard, score],
  );

  return (
    <div
      onClick={view === "summary" || view === "leaderboard" ? () => !locked && onRestart() : undefined}
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: view === "form" ? "none" : "auto",
        cursor: view === "form" || locked ? undefined : "pointer",
        fontFamily: font.ui,
      }}
    >
      <GlassPanel style={{ pointerEvents: "auto" }}>
        {view !== "leaderboard" && (
          <GameOverHeader
            score={score}
            bestScore={bestScore}
            previousBest={previousBest}
            cheatUnlocked={cheatUnlocked}
            extraBadge={
              view === "form" && qualifies ? (
                <span style={badgeWarn}>
                  You made the top {LEADERBOARD_SIZE}
                </span>
              ) : !ranked ? (
                <span style={badgeNeutral}>
                  Practice run · not ranked
                </span>
              ) : null
            }
          />
        )}

        {view !== "leaderboard" && renderMissions?.({ view, locked })}

        {view === "summary" && (
          <GameOverSummary
            locked={locked}
            // A board that arrives after the layout froze can still turn out to qualify
            offerSave={ranked && (board.status === "error" || qualifies)}
            onRestart={onRestart}
            onShowLeaderboard={() => setChosenView("leaderboard")}
            onSaveScore={() => setChosenView("form")}
          />
        )}

        {view === "form" && runTicket && (
          <LeaderboardForm
            runTicket={runTicket}
            score={score}
            skinName={skin.name}
            locked={locked}
            onSaved={handleSaved}
            onSavedAndRestart={onRestart}
            onSkip={onRestart}
          />
        )}

        {view === "leaderboard" && (
          <GameOverLeaderboard board={board} saved={saved} locked={locked} onRestart={onRestart} />
        )}

        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
          {/* Shown in every view: runs that make the board open on the name form, and those are the ones worth sharing */}
          <GameOverShareButton score={score} bestScore={bestScore} skin={skin} runStats={runStats} locked={locked} />
          <GameOverLinkButton onClick={onHome}>Home / change bike</GameOverLinkButton>
        </div>
      </GlassPanel>
    </div>
  );
}
