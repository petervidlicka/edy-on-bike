/**
 * Small in-run hint pill for first-time players. Never intercepts input.
 */
import type { CSSProperties } from "react";
import { color, font, safeInset } from "./ui/tokens";

/**
 * Always-mounted live region, so screen readers announce text swapped into it. Sits top-centre
 * below the canvas-drawn combo meter (12-85px) and the unlock toast (24%), clear of the corner
 * controls on an 844x390 landscape phone. One line only (`nowrap`): at the 1.05rem cap the longest
 * hint is about 370px wide, well inside a 667px landscape phone, so the pill never grows down
 * into the trick D-pad; the max width and ellipsis are a safety net for tiny screens.
 */
const regionStyle: CSSProperties = {
  position: "fixed",
  top: "40%",
  left: "50%",
  transform: "translateX(-50%)",
  maxWidth: `calc(100vw - ${safeInset.left} - ${safeInset.right})`,
  pointerEvents: "none",
  zIndex: 19,
};

/** White glass like the HUD chips; applied only while there is text, so the idle region is invisible. */
const pillStyle: CSSProperties = {
  color: color.navy,
  fontFamily: font.display,
  fontSize: "clamp(0.85rem, 2.6vw, 1.05rem)",
  fontWeight: 600,
  letterSpacing: "0.03em",
  textAlign: "center",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  background: "rgba(255,255,255,0.6)",
  backdropFilter: "blur(24px) saturate(180%)",
  WebkitBackdropFilter: "blur(24px) saturate(180%)",
  border: "1.5px solid rgba(255,255,255,0.7)",
  borderRadius: "18px",
  padding: "0.4rem 1.2rem",
  boxShadow: "0 2px 20px rgba(0,0,0,0.12), inset 0 1.5px 0 rgba(255,255,255,0.8)",
};

/**
 * @param props - `message` to show; an empty live region stays mounted when null.
 * @example
 * <OnboardingHint message="Launch & flip!" />
 */
export function OnboardingHint({ message }: { message: string | null }) {
  return (
    <div role="status" style={regionStyle}>
      {message && <div style={pillStyle}>{message}</div>}
    </div>
  );
}
