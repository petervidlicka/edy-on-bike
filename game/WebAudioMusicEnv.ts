/**
 * The real browser implementation of {@link MusicAudioEnv}: the game's shared AudioContext,
 * fetch for loading and setTimeout for timers.
 */
import type { MusicAudioEnv } from "./MusicTypes";

/**
 * Wires the Web Audio music player to the browser.
 * @param getContext - SoundManager's lazily created shared context; called only when music
 *   actually needs it, so the context is still created inside a user gesture. It is never
 *   called from inside a fetch continuation, which could run after the game was torn down.
 * @returns An environment for `new MusicPlayer(env)`.
 * @example
 * const music = new MusicPlayer(createWebAudioMusicEnv(() => this.getCtx()));
 */
export function createWebAudioMusicEnv(getContext: () => AudioContext): MusicAudioEnv {
  return {
    getContext,
    async fetchBytes(url, signal) {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.arrayBuffer();
    },
    setTimer(fn, ms) {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
}
