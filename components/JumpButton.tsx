/**
 * On-screen jump button, bottom left. Shared by the single-player HUD (`HUD.tsx`) and the
 * multiplayer race screen (`MultiplayerGameCanvas.tsx`) so touch players get the same control in both.
 */
import { memo } from "react";
import { useGamepadConnected } from "@/hooks/useGamepad";
import { isGhostClick, markTouchHandled } from "@/lib/dom";
import { color, font, glassSurfaceSmall, safeInset } from "./ui/tokens";

/**
 * Jump button, bottom left. Reacts on touchstart (no tap delay) and on mouse click, ignoring the
 * click a browser synthesises after a handled touch. Hidden while a gamepad's A button does the job.
 * @param props - `onJump` is called on each press; it should be a stable callback (e.g. from `useCallback`).
 * @example
 * <JumpButton onJump={handleJump} />
 */
export const JumpButton = memo(function JumpButton({ onJump }: { onJump: () => void }) {
  const hasGamepad = useGamepadConnected();
  if (hasGamepad) return null;
  return (
    <button
      onTouchStart={(e) => { e.preventDefault(); markTouchHandled(); onJump(); }}
      onClick={() => { if (isGhostClick()) return; onJump(); }}
      title="Jump (tap or space)"
      aria-label="Jump"
      style={{
        ...glassSurfaceSmall,
        position: "fixed",
        bottom: safeInset.bottom,
        left: safeInset.left,
        width: "80px",
        height: "80px",
        borderRadius: "50%",
        color: color.ink,
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "2px",
        padding: 0,
        fontFamily: font.ui,
      }}
    >
      <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="6 15 12 9 18 15" />
      </svg>
      <span style={{ fontSize: "12px", fontWeight: 800, letterSpacing: "0.08em", lineHeight: 1, pointerEvents: "none" }}>JUMP</span>
    </button>
  );
});
