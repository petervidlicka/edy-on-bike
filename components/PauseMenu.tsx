"use client";

/**
 * Pause overlay for single-player runs: Resume / Restart / Home plus audio
 * toggles. Resuming goes through a short 3-2-1 countdown so a kid isn't thrown
 * back mid-air with no warning.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Engine } from "@/game/Engine";
import {
  CONTROL_MODES,
  CONTROL_MODE_LABELS,
  useControlMode,
  useIsTouchDevice,
} from "@/hooks/useControlMode";
import { useGamepadConnected, useGamepadPress } from "@/hooks/useGamepad";
import { useCanVibrate } from "@/hooks/useHapticFeedback";
import { isTyping } from "@/lib/dom";
import { isTouchDevice } from "@/lib/platform";
import { CountdownOverlay } from "./CountdownOverlay";
import { GlassPanel } from "./ui/GlassPanel";
import { ScreenTitle } from "./ui/ScreenTitle";
import { GlassButton } from "./ui/GlassButton";
import { font, text } from "./ui/tokens";

/** Time each countdown number stays on screen (3 numbers = 1.5 s total). */
const COUNTDOWN_STEP_MS = 500;
const COUNTDOWN_START = 3;

interface PauseMenuProps {
  engineRef: React.RefObject<Engine | null>;
  musicMuted: boolean;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
  vibrationOn: boolean;
  onToggleVibration: () => void;
  /** Restarts into a fresh run; the screen settles the run's missions before it restarts the engine. */
  onRestart: () => void;
  /** Leaves the run for the start screen; settles the run's missions first, like `onRestart`. */
  onHome: () => void;
  /**
   * The missions block (live progress), composed by the screen. It sits beside the menu and both
   * columns shrink with the screen, so a short landscape phone does not grow taller.
   */
  missionSlots?: ReactNode;
}

/**
 * Overlay shown while the player has paused. Mount it only while the engine holds
 * a "user" pause; it owns the keys that act on a paused game (Space or gamepad A
 * resumes without also jumping, Esc/P or gamepad Menu resume or cancel the countdown).
 * @param props - Engine ref, audio state and toggles to mirror the HUD, the restart / home actions and the optional missions block.
 * @example
 * {userPaused && <PauseMenu engineRef={engineRef} musicMuted={m} sfxMuted={s} onToggleMusic={tm} onToggleSfx={ts} vibrationOn={v} onToggleVibration={tv} onRestart={restart} onHome={home} />}
 */
export function PauseMenu({
  engineRef,
  musicMuted,
  sfxMuted,
  onToggleMusic,
  onToggleSfx,
  vibrationOn,
  onToggleVibration,
  onRestart,
  onHome,
  missionSlots,
}: PauseMenuProps) {
  const canVibrate = useCanVibrate();
  const [controlMode, setControlMode] = useControlMode();
  // Swipes only exist on touch screens, and a connected gamepad replaces the on-screen controls
  const isTouch = useIsTouchDevice();
  const hasGamepad = useGamepadConnected();
  const showControls = isTouch && !hasGamepad;
  const [countdown, setCountdown] = useState<number | null>(null);

  // Tick 3 → 2 → 1, then hand control back to the engine.
  useEffect(() => {
    if (countdown === null) return;
    const timer = setTimeout(() => {
      if (countdown > 1) {
        setCountdown(countdown - 1);
      } else {
        setCountdown(null);
        engineRef.current?.resume("user");
      }
    }, COUNTDOWN_STEP_MS);
    return () => clearTimeout(timer);
  }, [countdown, engineRef]);

  // Leaving the tab mid-countdown backs out to the menu; otherwise the timer would finish in
  // the background and the player would come back straight into the run. On touch devices a
  // lost focus (notification shade, Control Center) counts too, as in usePauseOnHidden.
  const counting = countdown !== null;
  useEffect(() => {
    if (!counting) return;
    const onVisibility = () => {
      if (document.hidden) setCountdown(null);
    };
    const onBlur = () => {
      if (isTouchDevice()) setCountdown(null);
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
    };
  }, [counting]);

  const startResume = useCallback(() => {
    // Inside the tap or key press, the one moment iOS lets an interrupted AudioContext resume.
    // A gamepad press is polled rather than a gesture, so there this does nothing useful.
    engineRef.current?.unlockAudio();
    setCountdown((c) => c ?? COUNTDOWN_START);
  }, [engineRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      engineRef.current?.unlockAudio();
      if (e.code === "Space") {
        // Capture phase + stop: the same press must not also reach the jump handler.
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) startResume();
      } else if ((e.code === "Escape" || e.code === "KeyP") && !e.repeat) {
        e.preventDefault();
        // Esc/P toggles: during the countdown it backs out to the menu.
        setCountdown((c) => (c === null ? COUNTDOWN_START : null));
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [startResume, engineRef]);

  // Same split as the keys: A resumes, Menu toggles. Claimed so the engine doesn't also jump or re-pause.
  useGamepadPress(
    (e) => {
      if (e.detail.button === "A") {
        e.stopImmediatePropagation();
        startResume();
      } else if (e.detail.button === "Start") {
        e.stopImmediatePropagation();
        setCountdown((c) => (c === null ? COUNTDOWN_START : null));
      }
    },
    { capture: true },
  );

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(30,41,59,0.28)",
        fontFamily: font.ui,
      }}
    >
      {countdown !== null ? (
        <CountdownOverlay label={countdown} />
      ) : (
        <GlassPanel>
          <ScreenTitle>Paused</ScreenTitle>
          <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-start", gap: 24, maxWidth: "100%" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "clamp(8px, 2vh, 16px)", flex: "0 0 auto", width: "min(300px, 100%)" }}>
              <GlassButton variant="primary" onClick={startResume} style={{ width: "100%" }}>
                Resume
              </GlassButton>
              <GlassButton variant="secondary" onClick={onRestart} style={{ width: "100%" }}>
                Restart
              </GlassButton>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", justifyContent: "center" }}>
                <GlassButton variant="quiet" onClick={onToggleMusic} aria-pressed={!musicMuted}>
                  Music: {musicMuted ? "Off" : "On"}
                </GlassButton>
                <GlassButton variant="quiet" onClick={onToggleSfx} aria-pressed={!sfxMuted}>
                  Sound: {sfxMuted ? "Off" : "On"}
                </GlassButton>
                {canVibrate && (
                  <GlassButton variant="quiet" onClick={onToggleVibration} aria-pressed={vibrationOn}>
                    Vibration: {vibrationOn ? "On" : "Off"}
                  </GlassButton>
                )}
              </div>
              {showControls && (
                <div
                  role="group"
                  aria-label="Controls"
                  style={{ display: "flex", gap: "0.25rem", alignItems: "center", justifyContent: "center", flexWrap: "wrap" }}
                >
                  <span style={text.label}>Controls</span>
                  {CONTROL_MODES.map((mode) => (
                    <GlassButton
                      key={mode}
                      variant="quiet"
                      onClick={() => setControlMode(mode)}
                      aria-pressed={controlMode === mode}
                      style={controlMode === mode ? { fontWeight: 800, textDecoration: "underline" } : undefined}
                    >
                      {CONTROL_MODE_LABELS[mode]}
                    </GlassButton>
                  ))}
                </div>
              )}
              <GlassButton variant="quiet" onClick={onHome}>
                Home / change bike
              </GlassButton>
            </div>
            {missionSlots}
          </div>
        </GlassPanel>
      )}
    </div>
  );
}
