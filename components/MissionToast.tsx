/**
 * Small in-run banner announcing a completed mission. Never intercepts input.
 */
import type { CSSProperties } from "react";
import { color, font, safeInset } from "./ui/tokens";

/**
 * Always-mounted polite live region, so screen readers announce text swapped into it. Sits
 * top-centre at 28%: below the unlock toast (24%, which it never shares the lane with, see
 * `useMissionToast`), clear of the trick popup under the score chip, and above the onboarding
 * hint (40%), so on a 390px-tall phone it spans about 109 to 145px against the hint's 156px.
 */
const regionStyle: CSSProperties = {
  position: "fixed",
  top: "28%",
  left: "50%",
  transform: "translateX(-50%)",
  maxWidth: `calc(100vw - ${safeInset.left} - ${safeInset.right})`,
  pointerEvents: "none",
  zIndex: 19,
};

/** Quieter than the unlock toast: white glass, one line, a green check. */
const pillStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "0.5rem",
  color: color.navy,
  fontFamily: font.display,
  fontSize: "clamp(0.8rem, 2.4vw, 1rem)",
  fontWeight: 600,
  letterSpacing: "0.03em",
  whiteSpace: "nowrap",
  background: "rgba(255,255,255,0.6)",
  backdropFilter: "blur(24px) saturate(180%)",
  WebkitBackdropFilter: "blur(24px) saturate(180%)",
  border: "1.5px solid rgba(21,128,61,0.35)",
  borderRadius: "18px",
  padding: "0.3rem 1rem",
  boxShadow: "0 2px 20px rgba(0,0,0,0.12), inset 0 1.5px 0 rgba(255,255,255,0.8)",
};

/**
 * @param props - `message` to show ("Mission complete: ..."); an empty live region stays mounted when null.
 * @example
 * <MissionToast message="Mission complete: Land a backflip" />
 */
export function MissionToast({ message }: { message: string | null }) {
  return (
    <div role="status" aria-live="polite" style={regionStyle}>
      {message && (
        <div style={pillStyle}>
          <span aria-hidden="true" style={{ color: color.success }}>✓</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{message}</span>
        </div>
      )}
    </div>
  );
}
