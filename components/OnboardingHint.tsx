/**
 * Small in-run hint pill for first-time players. Never intercepts input.
 */
import type { CSSProperties } from "react";
import { color, font, safeInset } from "./ui/tokens";

/**
 * White glass like the HUD chips. Sits top-centre below the canvas-drawn combo meter (12-85px)
 * and the unlock toast (24%), clear of the corner controls on an 844x390 landscape phone;
 * the horizontal inset keeps it out of the notch / rounded corners.
 */
const hintStyle: CSSProperties = {
  position: "fixed",
  top: "40%",
  left: "50%",
  transform: "translateX(-50%)",
  maxWidth: `calc(100vw - 2 * ${safeInset.left})`,
  pointerEvents: "none",
  zIndex: 19,
  color: color.navy,
  fontFamily: font.display,
  fontSize: "1.05rem",
  fontWeight: 600,
  letterSpacing: "0.03em",
  textAlign: "center",
  background: "rgba(255,255,255,0.6)",
  backdropFilter: "blur(24px) saturate(180%)",
  WebkitBackdropFilter: "blur(24px) saturate(180%)",
  border: "1.5px solid rgba(255,255,255,0.7)",
  borderRadius: "18px",
  padding: "0.4rem 1.2rem",
  boxShadow: "0 2px 20px rgba(0,0,0,0.12), inset 0 1.5px 0 rgba(255,255,255,0.8)",
};

/**
 * @param props - `message` to show; renders nothing when null.
 * @example
 * <OnboardingHint message="Launch & flip!" />
 */
export function OnboardingHint({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" style={hintStyle}>
      {message}
    </div>
  );
}
