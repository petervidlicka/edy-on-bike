/**
 * The real browser implementation of {@link MusicAudioEnv}: the game's shared AudioContext,
 * fetch + decodeAudioData for loading, and setTimeout for timers.
 */
import type { MusicAudioEnv, MusicBuffer } from "./MusicTypes";

/**
 * Wires the Web Audio music player to the browser.
 * @param getContext - SoundManager's lazily created shared context; called only when music
 *   actually needs it, so the context is still created inside a user gesture.
 * @returns An environment for `new MusicPlayer(env)`.
 * @example
 * const music = new MusicPlayer(createWebAudioMusicEnv(() => this.getCtx()));
 */
export function createWebAudioMusicEnv(getContext: () => AudioContext): MusicAudioEnv {
  return {
    getContext,
    async load(url: string): Promise<MusicBuffer> {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return getContext().decodeAudioData(await response.arrayBuffer());
    },
    setTimer(fn, ms) {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
}
