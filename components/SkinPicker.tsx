"use client";

/**
 * Horizontal bike picker (start screen and multiplayer lobby). Locked bikes show the best
 * score that unlocks them; only unlocked ones can be selected.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SkinId, SkinDefinition } from "@/game/types";
import { SKINS, isSkinUnlocked } from "@/game/skins";
import { getHiddenEdges, getScrollLeftToCenter, type HiddenEdges } from "@/lib/scrollEdges";
import { isGhostClick, markTouchHandled } from "@/lib/dom";
import { SkinPreview, SKIN_PREVIEW_H, SKIN_PREVIEW_W } from "./SkinPreview";
import { color, font, radius } from "./ui/tokens";

interface SkinPickerProps {
  selectedSkinId: SkinId;
  bestScore: number;
  cheatUnlocked: boolean;
  onSelectSkin: (id: SkinId) => void;
}

function SkinCard({
  skin,
  isSelected,
  isUnlocked,
  onSelect,
}: {
  skin: SkinDefinition;
  isSelected: boolean;
  isUnlocked: boolean;
  onSelect: () => void;
}) {
  // Touch selects on touchend (no tap delay); the click the browser then synthesises is
  // ignored, so one tap is one save instead of two
  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      e.stopPropagation();
      markTouchHandled();
      if (isUnlocked) onSelect();
    },
    [isUnlocked, onSelect]
  );
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isGhostClick()) return;
      if (isUnlocked) onSelect();
    },
    [isUnlocked, onSelect]
  );

  return (
    <button
      type="button"
      onClick={handleClick}
      onTouchEnd={handleTouchEnd}
      aria-pressed={isSelected}
      aria-disabled={!isUnlocked}
      data-skin-id={skin.id}
      title={isUnlocked ? skin.name : `${skin.name}: reach a best of ${skin.unlockScore} to unlock`}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.25rem",
        flexShrink: 0,
        width: "104px",
        padding: "0.4rem 0.5rem",
        borderRadius: radius.md,
        border: isSelected ? `2px solid ${color.navy}` : "1px solid rgba(30,41,59,0.12)",
        background: isSelected
          ? "rgba(255,255,255,0.92)"
          : isUnlocked
            ? "rgba(255,255,255,0.6)"
            : "rgba(255,255,255,0.35)",
        boxShadow: isSelected ? "0 4px 14px rgba(39,67,94,0.25)" : "none",
        cursor: isUnlocked ? "pointer" : "default",
        fontFamily: font.ui,
        transition: "border-color 0.15s, background 0.15s, box-shadow 0.15s",
        pointerEvents: "auto",
      }}
    >
      <SkinPreview
        skin={skin}
        style={{
          // Shrinks on short landscape phones so the whole start screen fits without scrolling
          height: `clamp(44px, 11vh, ${SKIN_PREVIEW_H}px)`,
          aspectRatio: `${SKIN_PREVIEW_W} / ${SKIN_PREVIEW_H}`,
          // Dim only the art, so the name and unlock score keep full contrast
          opacity: isUnlocked ? 1 : 0.35,
          filter: isUnlocked ? "none" : "grayscale(1)",
        }}
      />
      <span
        style={{
          // Long names shrink instead of wrapping so every card keeps the same height
          fontSize: skin.name.length > 11 ? "0.68rem" : "0.8rem",
          fontWeight: 700,
          color: color.ink,
          textAlign: "center",
          lineHeight: 1.2,
          whiteSpace: "nowrap",
        }}
      >
        {skin.name}
      </span>
      {!isUnlocked && (
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.25rem",
            fontSize: "0.7rem",
            fontWeight: 700,
            color: color.muted,
          }}
        >
          <LockIcon />
          Best <span style={{ fontFamily: font.mono }}>{skin.unlockScore}</span>
        </span>
      )}
    </button>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function SkinPicker({
  selectedSkinId,
  bestScore,
  cheatUnlocked,
  onSelectSkin,
}: SkinPickerProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<HiddenEdges>({ start: false, end: false });

  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const next = getHiddenEdges(el.scrollLeft, el.clientWidth, el.scrollWidth);
    setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, []);

  // Bring the selected card into view by scrolling only this container (scrollIntoView would
  // also shift the surrounding panel). Instant, so there is no animation on first mount.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const card = el?.querySelector<HTMLElement>(`[data-skin-id="${selectedSkinId}"]`);
    if (!el || !card) return;
    const cardLeft = card.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollLeft = getScrollLeftToCenter(cardLeft, card.offsetWidth, el.clientWidth, el.scrollWidth);
    updateEdges();
  }, [selectedSkinId, updateEdges]);

  useEffect(() => {
    window.addEventListener("resize", updateEdges);
    return () => window.removeEventListener("resize", updateEdges);
  }, [updateEdges]);

  const FADE = "24px";
  const mask = `linear-gradient(to right, ${edges.start ? "transparent" : "#000"}, #000 ${FADE}, #000 calc(100% - ${FADE}), ${edges.end ? "transparent" : "#000"})`;

  const handleContainerEvent = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      e.stopPropagation();
    },
    []
  );

  return (
    <div
      ref={scrollerRef}
      onScroll={updateEdges}
      onClick={handleContainerEvent}
      onTouchStart={handleContainerEvent}
      onTouchEnd={handleContainerEvent}
      style={{
        display: "flex",
        gap: "0.5rem",
        overflowX: "auto",
        padding: "0.25rem",
        maxWidth: "min(calc(100vw - 72px), 672px)",
        // A horizontal scroller also clips vertically, so never let a cramped flex column squash it
        flexShrink: 0,
        pointerEvents: "auto",
        WebkitOverflowScrolling: "touch",
        // Soft fade on whichever side still has hidden bikes
        maskImage: mask,
        WebkitMaskImage: mask,
      }}
    >
      {SKINS.map((skin) => (
        <SkinCard
          key={skin.id}
          skin={skin}
          isSelected={skin.id === selectedSkinId}
          isUnlocked={isSkinUnlocked(skin, bestScore, cheatUnlocked)}
          onSelect={() => onSelectSkin(skin.id)}
        />
      ))}
    </div>
  );
}
