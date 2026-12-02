"use client";

/**
 * "Share" on the game-over screen: renders the run card on click (never on every game
 * over) and hands it to the share sheet, with the same short inline feedback as the
 * lobby's invite button.
 */
import { useCallback, useEffect, useState } from "react";
import type { RunStats } from "@/game/RunStats";
import type { SkinDefinition } from "@/game/types";
import { share, type ShareResult } from "@/lib/share";
import { buildRunCard } from "@/lib/runCard";
import { renderRunCard } from "@/lib/renderRunCard";
import { GameOverLinkButton } from "./GameOverLinkButton";
import { ShareIcon } from "./ui/icons";

interface GameOverShareButtonProps {
  score: number;
  bestScore: number;
  skin: SkinDefinition;
  /** The finished run; null until the engine reports it. */
  runStats: RunStats | null;
}

type Status = "idle" | "working" | Exclude<ShareResult, "cancelled">;

const FEEDBACK_MS = 2000;

const LABELS: Record<Status, string> = {
  idle: "Share",
  working: "Preparing…",
  shared: "Shared",
  downloaded: "Saved image",
  copied: "Link copied",
  failed: "Can't share",
};

/**
 * Renders nothing for runs that can't be shared: unranked ones (debug course, cheats) and
 * zero scores.
 * @param props - The run's score, saved best, skin and stats.
 * @example
 * <GameOverShareButton score={420} bestScore={900} skin={skin} runStats={runStats} />
 */
export function GameOverShareButton({ score, bestScore, skin, runStats }: GameOverShareButtonProps) {
  const [status, setStatus] = useState<Status>("idle");

  useEffect(() => {
    if (status === "idle" || status === "working") return;
    const id = setTimeout(() => setStatus("idle"), FEEDBACK_MS);
    return () => clearTimeout(id);
  }, [status]);

  const handleShare = useCallback(async () => {
    if (!runStats) return;
    setStatus("working");
    const content = buildRunCard({ score, bestScore, skin, runStats });
    let blob: Blob;
    try {
      blob = await renderRunCard(content, skin);
    } catch (error) {
      console.error("[runCard] Rendering the run card failed", error);
      setStatus("failed");
      return;
    }
    const result = await share({
      title: content.shareTitle,
      text: content.shareText,
      url: content.shareUrl,
      image: { blob, fileName: "edy-on-bike-run.png" },
    });
    // A dismissed share sheet isn't worth a message
    setStatus(result === "cancelled" ? "idle" : result);
  }, [score, bestScore, skin, runStats]);

  if (!runStats || !runStats.ranked || score <= 0) return null;

  return (
    <GameOverLinkButton onClick={handleShare} disabled={status === "working"}>
      <ShareIcon />
      {LABELS[status]}
    </GameOverLinkButton>
  );
}
