/**
 * Keyboard, touch and gamepad controls shared by the single-player and multiplayer
 * game screens, so both map every input to the same moves.
 */
import { useEffect } from "react";
import type { Engine } from "@/game/Engine";
import { GameState } from "@/game/types";
import { addGamepadPressListener, type GamepadPressEvent } from "@/lib/gamepad";
import { isButton, isTyping } from "@/lib/dom";
import {
  TAP_HOLD_MS,
  createSwipeRecognizer,
  isRightHalf,
  type SwipeDecision,
} from "@/game/input/swipeRecognizer";
import { useControlMode, usesSwipe } from "./useControlMode";

/** The four trick directions, shared by the arrow keys, the D-pad and the left stick. */
type TrickDirection = "Up" | "Down" | "Left" | "Right";

const ARROW_KEY_TRICKS: Partial<Record<string, TrickDirection>> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};

/** How a screen wants raw input mapped onto the engine. */
export interface UseEngineInputOptions {
  /**
   * Let Space or a tap start a run from the idle screen. Single-player only;
   * a multiplayer race is started by the server, not by the player.
   */
  allowIdleStart: boolean;
  /**
   * Let Esc, P or the gamepad Menu button pause the run. Single-player only; a multiplayer race can't be
   * paused by the player. While paused (for any reason) all other input is ignored.
   */
  allowPause?: boolean;
}

/**
 * Wires Space/tap/gamepad A to jump (and, while the rider is crashing, to skip the crash animation)
 * and the arrow keys, D-pad or left stick to tricks (↓ backflip, ↑ frontflip, ← superman, → no-hander).
 * With the Swipe or Both control mode, touches that start on the right half go through the swipe
 * recogniser instead: a tap there jumps as soon as it is known to be a tap (touchend, or a short hold),
 * and a swipe does the trick for its direction. The left half and the D-pad mode keep jumping on touchstart.
 * Ignores input aimed at form fields and buttons so typing a name or pressing an overlay button never
 * makes the rider jump. Overlays claim gamepad presses in the capture phase, as they do keys.
 * @param engineRef - The engine to drive; a null ref ignores input.
 * @param canvasRef - Canvas that receives touch input.
 * @param options - Whether a jump may start the run from idle, and whether Esc/P may pause.
 * @example
 * useEngineInput(engineRef, canvasRef, { allowIdleStart: true });
 */
export function useEngineInput(
  engineRef: React.RefObject<Engine | null>,
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  { allowIdleStart, allowPause = false }: UseEngineInputOptions,
): void {
  const [controlMode] = useControlMode();
  const swipeEnabled = usesSwipe(controlMode);

  useEffect(() => {
    const jumpIfAllowed = (isKeyRepeat = false) => {
      const engine = engineRef.current;
      if (!engine || engine.isPaused()) return;
      const state = engine.getState();
      if (state === GameState.RUNNING || (allowIdleStart && state === GameState.IDLE)) {
        engine.jump();
      } else if (state === GameState.CRASHING && !isKeyRepeat) {
        // A fresh press skips the crash animation (the engine decides if it may); a held key must not
        engine.jump();
      }
    };

    const trick = (direction: TrickDirection) => {
      const engine = engineRef.current;
      if (!engine || engine.isPaused()) return;
      if (direction === "Down") engine.backflip();
      else if (direction === "Up") engine.frontflip();
      else if (direction === "Left") engine.superman();
      else engine.noHander();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      engine?.unlockAudio();
      // Esc/P only pause here; resuming is the pause menu's job (it shows the countdown).
      if (allowPause && (e.code === "Escape" || e.code === "KeyP") && !e.repeat) {
        if (!isTyping(e.target)) engine?.pause("user");
        return;
      }
      if (e.code === "Space") {
        if (isTyping(e.target)) return;
        e.preventDefault();
        jumpIfAllowed(e.repeat);
      }
      const direction = ARROW_KEY_TRICKS[e.code];
      if (direction) {
        e.preventDefault();
        if (e.repeat) return; // prevent key-repeat from queueing extra tricks
        trick(direction);
      }
    };

    // Gamepad presses never repeat, so a held button can't skip the crash or queue tricks
    const handleGamepad = (e: GamepadPressEvent) => {
      const { button } = e.detail;
      // Presses come from a requestAnimationFrame poll, not a user gesture, so this cannot unlock
      // a suspended context; it only helps where the browser already allows audio
      engineRef.current?.unlockAudio();
      if (button === "A") jumpIfAllowed();
      else if (button === "Start" && allowPause) engineRef.current?.pause("user");
      else if (button === "Up" || button === "Down" || button === "Left" || button === "Right") trick(button);
    };

    // Right-half touches in swipe modes: the jump waits until the touch is known to be a tap.
    // Each touch resolves once, and touchstart never repeats, so a held finger can't re-jump.
    const recognizer = createSwipeRecognizer();
    const holdTimers = new Map<number, ReturnType<typeof setTimeout>>();

    const clearHold = (id: number) => {
      const timer = holdTimers.get(id);
      if (timer !== undefined) clearTimeout(timer);
      holdTimers.delete(id);
    };

    const applyDecision = (decision: SwipeDecision | null) => {
      if (!decision) return;
      clearHold(decision.id);
      if (decision.kind === "tap") jumpIfAllowed();
      else trick(decision.direction);
    };

    const handleTouch = (e: TouchEvent) => {
      engineRef.current?.unlockAudio();
      if (isTyping(e.target) || isButton(e.target)) return;
      e.preventDefault();
      if (!swipeEnabled) {
        jumpIfAllowed();
        return;
      }
      const surface = e.currentTarget instanceof HTMLElement ? e.currentTarget.getBoundingClientRect() : null;
      const left = surface?.left ?? 0;
      const width = surface?.width ?? window.innerWidth;
      let jumpNow = false;
      for (const touch of Array.from(e.changedTouches)) {
        if (!isRightHalf(touch.clientX, left, width)) {
          jumpNow = true; // the left half always jumps instantly
          continue;
        }
        const id = touch.identifier;
        recognizer.start(id, touch.clientX, touch.clientY, performance.now());
        clearHold(id);
        holdTimers.set(
          id,
          setTimeout(() => {
            holdTimers.delete(id);
            applyDecision(recognizer.hold(id, performance.now()));
          }, TAP_HOLD_MS),
        );
      }
      if (jumpNow) jumpIfAllowed();
    };

    const handleTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      for (const touch of Array.from(e.changedTouches)) {
        applyDecision(recognizer.move(touch.identifier, touch.clientX, touch.clientY, performance.now()));
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      for (const touch of Array.from(e.changedTouches)) {
        applyDecision(recognizer.end(touch.identifier, touch.clientX, touch.clientY, performance.now()));
        clearHold(touch.identifier);
      }
    };

    const handleTouchCancel = (e: TouchEvent) => {
      for (const touch of Array.from(e.changedTouches)) {
        recognizer.cancel(touch.identifier);
        clearHold(touch.identifier);
      }
    };

    // touchend (not touchstart) is what grants user activation on iOS; attach on window so taps
    // on sibling HUD buttons (JumpButton, TrickDpad, AudioControls) also unlock an interrupted context
    const handleUnlock = () => engineRef.current?.unlockAudio();

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("touchend", handleUnlock, { passive: true });
    window.addEventListener("click", handleUnlock);
    const removeGamepad = addGamepadPressListener(handleGamepad);
    const canvas = canvasRef.current;
    canvas?.addEventListener("touchstart", handleTouch, { passive: false });
    if (swipeEnabled) {
      canvas?.addEventListener("touchmove", handleTouchMove, { passive: false });
      canvas?.addEventListener("touchend", handleTouchEnd);
      canvas?.addEventListener("touchcancel", handleTouchCancel);
    }
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("touchend", handleUnlock);
      window.removeEventListener("click", handleUnlock);
      removeGamepad();
      canvas?.removeEventListener("touchstart", handleTouch);
      canvas?.removeEventListener("touchmove", handleTouchMove);
      canvas?.removeEventListener("touchend", handleTouchEnd);
      canvas?.removeEventListener("touchcancel", handleTouchCancel);
      // No timer may outlive the effect (unmount or mode change), or a stale tap would jump later
      holdTimers.forEach((timer) => clearTimeout(timer));
      holdTimers.clear();
      recognizer.reset();
    };
  }, [engineRef, canvasRef, allowIdleStart, allowPause, swipeEnabled]);
}
