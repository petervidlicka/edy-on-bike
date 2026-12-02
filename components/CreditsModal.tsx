"use client";

/**
 * About / Credits dialog opened from the start screen: controls reference, music and
 * voice credits and the privacy link. App stores expect third-party credits to be visible in the app.
 */
import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useGamepadConnected, useGamepadPress } from "@/hooks/useGamepad";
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
  ["Frontflip / Backflip", "Arrow ↑ / ↓, the on-screen trick controls, or gamepad D-pad or left stick ↑ / ↓"],
  ["Superman / No hander", "Arrow ← / →, the on-screen trick controls, or gamepad D-pad or left stick ← / →"],
  ["Grind", "Land on top of a rideable obstacle, such as a container or bus stop"],
  ["Pause", "Esc or P, the pause button, or gamepad Menu"],
];

const sectionStyle = { display: "flex", flexDirection: "column", gap: 6, width: "100%" } as const;
const itemStyle = { ...text.body, fontSize: "0.875rem", fontWeight: 600, lineHeight: 1.35 } as const;
const linkStyle = { color: color.navy, textDecoration: "underline" } as const;
const headingStyle = { ...text.label, fontSize: "0.75rem" } as const;

const FOCUSABLE = "a[href], button:not([disabled])";

/** No-op subscription: lets `useSyncExternalStore` tell client from server without an effect. */
const subscribeNever = () => () => {};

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
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const hasGamepad = useGamepadConnected();
  // Portal only after mount, so server rendering never touches document.body
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Focus the dialog itself on open (screen readers start at the title, the panel stays scrolled
  // to the top) and give focus back to the opener (the About button) on close
  useEffect(() => {
    if (!mounted) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus({ preventScroll: true });
    return () => opener?.focus();
  }, [mounted]);

  // Game input is blocked structurally (`isModalOpen()` in the engine and cheat-code hooks);
  // this listener only covers what the dialog itself needs
  useEffect(() => {
    if (!mounted) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.preventDefault();
        // Stop here so the pause handler can't see the key once the dialog has unmounted
        e.stopImmediatePropagation();
        if (!e.repeat) onCloseRef.current();
        return;
      }
      // A held Enter or Space would re-fire the focused button on every repeat
      if ((e.code === "Enter" || e.code === "Space") && e.repeat) {
        e.preventDefault();
        return;
      }
      if (e.code === "Tab") {
        // Keep focus inside the dialog (the dialog itself is the first stop)
        const dialog = dialogRef.current;
        if (!dialog) return;
        const items = [dialog, ...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (!dialog.contains(active)) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [mounted]);

  // Gamepad: A presses the focused element (Close when the dialog itself has focus), D-pad / stick scrolls, B closes
  useGamepadPress((e) => {
    const { button } = e.detail;
    if (button === "B") onClose();
    else if (button === "A") {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== dialogRef.current && dialogRef.current?.contains(active)) {
        active.click();
      } else {
        onClose();
      }
    } else if (button === "Up" || button === "Down") {
      dialogRef.current?.scrollBy({ top: button === "Up" ? -80 : 80 });
    }
  });

  if (!mounted) return null;

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        // Same level as the fullscreen hint (9998) but later in the document, so it paints above it
        // and everything on the start screen, while staying under the rotate-device overlay (9999)
        zIndex: 9998,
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
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(560px, 100%)",
          alignItems: "stretch",
          overscrollBehavior: "contain",
          outline: "none",
          maxHeight: "calc(100dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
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
          {hasGamepad && <p style={{ ...headingStyle, textAlign: "center" }}>Ⓑ: close</p>}
        </div>
      </GlassPanel>
    </div>,
    document.body,
  );
}
