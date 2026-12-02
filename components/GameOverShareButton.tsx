"use client";

/**
 * "Share" on the game-over screen: renders the run card on click (never on every game
 * over) and hands it to the share sheet, with the same short inline feedback as the
 * lobby's invite button. Browsers only open the share sheet shortly after a tap, so the
 * rendered card is cached: if the tap expired while the card was drawing, the next tap
 * shares the cached card with no work in between.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { RunStats } from "@/game/RunStats";
import type { SkinDefinition } from "@/game/types";
import { isNative } from "@/lib/platform";
import { share, type ShareImage, type ShareResult } from "@/lib/share";
import { buildRunCard, type RunCardContent } from "@/lib/runCard";
import { renderRunCard } from "@/lib/renderRunCard";
import { GlassButton } from "./ui/GlassButton";
import { ShareIcon } from "./ui/icons";

interface GameOverShareButtonProps {
  score: number;
  bestScore: number;
  skin: SkinDefinition;
  /** The finished run; null until the engine reports it. */
  runStats: RunStats | null;
  /** The screen's input lockout: ignore taps for the same moment "Play again" does. */
  locked: boolean;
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
  needsTap: "Tap to share",
};

/** The card rendered for this run (the button lives one game over, so the cache can't go stale). */
interface CachedCard {
  content: RunCardContent;
  image: ShareImage;
}

/**
 * Renders nothing for runs that can't be shared: unranked ones (debug course, cheats) and
 * zero scores.
 * @param props - The run's score, saved best, skin, stats and the screen's lockout flag.
 * @example
 * <GameOverShareButton score={420} bestScore={900} skin={skin} runStats={runStats} locked={false} />
 */
export function GameOverShareButton({ score, bestScore, skin, runStats, locked }: GameOverShareButtonProps) {
  const [status, setStatus] = useState<Status>("idle");
  // Refs, not state: guards must hold between two clicks in the same frame
  const busyRef = useRef(false);
  const unmountedRef = useRef(false);
  const cardRef = useRef<CachedCard | null>(null);

  // Set in cleanup so a restart mid-render can't open a share sheet over the new run
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (status === "idle" || status === "working" || status === "needsTap") return;
    const id = setTimeout(() => setStatus("idle"), FEEDBACK_MS);
    return () => clearTimeout(id);
  }, [status]);

  /** Opens the share sheet; no awaits before it, so a fresh tap still counts as user activation. */
  const shareCard = useCallback((card: CachedCard) => {
    busyRef.current = true;
    return share({
      title: card.content.shareTitle,
      text: card.content.shareText,
      url: card.content.shareUrl,
      image: card.image,
    }).then((result) => {
      busyRef.current = false;
      if (unmountedRef.current) return;
      // A dismissed share sheet isn't worth a message
      setStatus(result === "cancelled" ? "idle" : result);
    });
  }, []);

  const handleShare = useCallback(async () => {
    if (!runStats || busyRef.current || locked) return;
    const cached = cardRef.current;
    if (cached) {
      setStatus("working");
      await shareCard(cached);
      return;
    }
    const content = buildRunCard({ score, bestScore, skin, runStats });
    busyRef.current = true;
    setStatus("working");

    // The app can't send the picture yet, so skip drawing it and share the text and link
    if (isNative()) {
      const result = await share({ title: content.shareTitle, text: content.shareText, url: content.shareUrl });
      busyRef.current = false;
      if (!unmountedRef.current) setStatus(result === "cancelled" ? "idle" : result);
      return;
    }

    let blob: Blob;
    try {
      blob = await renderRunCard(content, skin);
    } catch (error) {
      console.error("[runCard] Rendering the run card failed", error);
      busyRef.current = false;
      if (!unmountedRef.current) setStatus("failed");
      return;
    }
    busyRef.current = false;
    if (unmountedRef.current) return;
    const card = { content, image: { blob, fileName: "edy-on-bike-run.png" } };
    cardRef.current = card;
    await shareCard(card);
  }, [runStats, locked, score, bestScore, skin, shareCard]);

  if (!runStats || !runStats.ranked || score <= 0) return null;

  // aria-disabled instead of disabled: a disabled button drops focus to the page, and the
  // next Space/Enter would then restart the game
  const inactive = status === "working" || locked;
  return (
    <GlassButton
      variant="quiet"
      aria-disabled={inactive}
      style={inactive ? { opacity: 0.45, cursor: "default" } : undefined}
      onClick={(e) => {
        e.stopPropagation();
        void handleShare();
      }}
    >
      <ShareIcon />
      <span aria-live="polite">{LABELS[status]}</span>
    </GlassButton>
  );
}
