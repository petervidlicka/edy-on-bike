"use client";

/**
 * About / Credits dialog opened from the start screen: controls reference, music and
 * voice credits and the privacy link. App stores expect third-party credits to be visible in the app.
 */
import { useEffect, useId, useRef } from "react";
import Link from "next/link";
import { useGamepadPress } from "@/hooks/useGamepad";
import {
  GENERATED_MUSIC_CREDIT,
  PRIVACY_PATH,
  UPPBEAT_TRACKS,
  VOICE_CREDIT,
  formatUppbeatCreditLine,
} from "@/lib/credits";
import { GlassPanel } from "./ui/GlassPanel";
import { ScreenTitle } from "./ui/ScreenTitle";
import { GlassButton } from "./ui/GlassButton";
import { color, font, text } from "./ui/tokens";

interface CreditsModalProps {
  /** Closes the dialog; focus goes back to whatever opened it. */
  onClose: () => void;
}

/** Controls as wired in `hooks/useEngineInput.ts`, `TrickDpad.tsx` and `lib/gamepad.ts`. */
const CONTROLS: ReadonlyArray<readonly [string, string]> = [
  ["Jump / double jump", "Space, the jump button, tap the screen, or gamepad Ⓐ. Press again in the air."],
  ["Frontflip / Backflip", "Arrow ↑ / ↓, the D-pad, or gamepad D-pad or left stick ↑ / ↓"],
  ["Superman / No hander", "Arrow ← / →, the D-pad, or gamepad D-pad or left stick ← / →"],
  ["Grind", "Land on top of a rideable obstacle, such as a container or bus stop"],
  ["Pause", "Esc or P, the pause button, or gamepad Menu"],
];

const sectionStyle = { display: "flex", flexDirection: "column", gap: 6, width: "100%" } as const;
const itemStyle = { ...text.body, fontSize: "0.875rem", fontWeight: 600, lineHeight: 1.35 } as const;
const linkStyle = { color: color.navy, textDecoration: "underline" } as const;
const headingStyle = { ...text.label, fontSize: "0.75rem" } as const;

const FOCUSABLE = "a[href], button:not([disabled])";

/**
 * Modal dialog rendered above the start screen. While mounted it claims keyboard and gamepad
 * input in the capture phase, so Space, Enter or Ⓐ can never start a run behind it; Esc / gamepad B close it.
 * Backdrop taps close it and never reach the scene. Render it as a sibling of the start panel
 * (not inside it), otherwise clicks bubble to the panel's tap-to-start handler.
 * @param props - The close action.
 * @example
 * {open && <CreditsModal onClose={() => setOpen(false)} />}
 */
export function CreditsModal({ onClose }: CreditsModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Move focus in on open and back to the opener (the About button) on close
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.querySelector("button")?.focus(); // the Close button
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) onCloseRef.current();
        return;
      }
      if (e.code === "Tab") {
        // Keep focus inside the dialog
        const items = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (!items || items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (!panelRef.current?.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      // Game keys (jump, tricks, pause) must not reach the engine. Default actions stay,
      // so Space / Enter still activate a focused button or link and arrows still scroll.
      if (e.code === "Space" || e.code === "Enter" || e.code === "KeyP" || e.code.startsWith("Arrow")) {
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  // Gamepad: B closes, every other press is swallowed so A cannot start a run
  useGamepadPress(
    (e) => {
      e.stopImmediatePropagation();
      if (e.detail.button === "B") onClose();
    },
    { capture: true },
  );

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        padding:
          "env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px)",
        background: "rgba(30,41,59,0.28)",
        fontFamily: font.ui,
        pointerEvents: "auto",
      }}
    >
      <GlassPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(560px, 100%)",
          alignItems: "stretch",
          overscrollBehavior: "contain",
          maxHeight: "calc(100dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))",
        }}
      >
        <div ref={panelRef} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div id={titleId} style={{ textAlign: "center" }}>
            <ScreenTitle>About</ScreenTitle>
          </div>

          <section style={sectionStyle}>
            <h3 style={headingStyle}>Controls</h3>
            <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {CONTROLS.map(([name, how]) => (
                <div key={name} style={itemStyle}>
                  <dt style={{ display: "inline", fontWeight: 800, color: color.ink }}>{name}: </dt>
                  <dd style={{ display: "inline", margin: 0 }}>{how}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section style={sectionStyle}>
            <h3 style={headingStyle}>Music</h3>
            {UPPBEAT_TRACKS.map((track) => (
              <p key={track.title} style={itemStyle}>
                {formatUppbeatCreditLine(track)}
                <br />
                <a href={track.artistUrl} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                  {track.artistUrl}
                </a>
                <br />
                License code: {track.licenseCode}
              </p>
            ))}
            <p style={itemStyle}>{GENERATED_MUSIC_CREDIT}</p>
          </section>

          <section style={sectionStyle}>
            <h3 style={headingStyle}>Voice</h3>
            <p style={itemStyle}>{VOICE_CREDIT}</p>
          </section>

          <Link href={PRIVACY_PATH} style={{ ...itemStyle, ...linkStyle }}>
            Privacy policy
          </Link>

          <div style={{ display: "flex", justifyContent: "center" }}>
            <GlassButton variant="secondary" onClick={onClose}>
              Close
            </GlassButton>
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}
