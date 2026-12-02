"use client";

/**
 * Canvas preview of a bike skin, shared by the skin picker cards and the lobby's rider
 * list so both draw the same art at the same backing size.
 */
import { useEffect, useRef, type CSSProperties } from "react";
import type { SkinDefinition } from "@/game/types";
import { drawSkinPreview } from "@/game/rendering";
import { computeBackingSize } from "@/game/rendering/resolution";

/** Logical size the preview art is drawn at; scale it on screen with `style`. The backing store is DPR-scaled on top. */
export const SKIN_PREVIEW_W = 72;
export const SKIN_PREVIEW_H = 79;

/**
 * @param props - The skin to draw, and the on-screen style (size, dimming).
 * @example
 * <SkinPreview skin={getSkinById("default")} style={{ width: 36, height: 40 }} />
 */
export function SkinPreview({ skin, style }: { skin: SkinDefinition; style?: CSSProperties }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    // Denser backing store (same CSS size) keeps the thumbnails sharp on HiDPI; the art still draws in logical units
    const backing = computeBackingSize(SKIN_PREVIEW_W, SKIN_PREVIEW_H, window.devicePixelRatio);
    canvas.width = backing.width;
    canvas.height = backing.height;
    ctx.setTransform(backing.scaleX, 0, 0, backing.scaleY, 0, 0);
    drawSkinPreview(ctx, skin, SKIN_PREVIEW_W, SKIN_PREVIEW_H);
  }, [skin]);

  return (
    <canvas
      ref={canvasRef}
      width={SKIN_PREVIEW_W}
      height={SKIN_PREVIEW_H}
      aria-hidden="true"
      // Callers that give no size get the logical size, so the denser backing store can't change the
      // layout; callers that size one axis keep their auto/aspect-ratio behaviour on the other.
      style={{
        ...(style?.width === undefined && style?.height === undefined ? { width: SKIN_PREVIEW_W, height: SKIN_PREVIEW_H } : null),
        imageRendering: "pixelated",
        ...style,
      }}
    />
  );
}
