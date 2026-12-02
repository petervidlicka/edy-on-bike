/**
 * Shared vocabulary for the background-music players: the controller contract SoundManager
 * talks to, the small slice of Web Audio the Web Audio player needs (so tests can fake it
 * without a DOM), and the music constants both players agree on.
 */

/** The suburban track every run starts on. */
export const DEFAULT_TRACK = "/music.mp3";

/** Target volume when music is playing (not muted, not ducked). */
export const MUSIC_VOLUME = 0.45;

/**
 * What SoundManager needs from a music backend. Two implementations exist: the Web Audio
 * player (the normal path, the only one that can control volume on iOS) and an
 * HTMLAudioElement fallback for environments without an AudioContext.
 */
export interface MusicController {
  /** Plays the current track from the beginning; no-op if already playing. */
  start(): void;
  /** Stops the music and rewinds. */
  stop(): void;
  /** Silences the music, keeping the position. */
  pause(): void;
  /** Continues after {@link MusicController.pause}. */
  resume(): void;
  /**
   * Mutes or unmutes the music. The Web Audio player stops its sources while muted and
   * continues the track from the position at mute on unmute (a biome change while muted
   * restarts the new track from 0); the element-based fallback keeps playing silently.
   */
  setMuted(muted: boolean): void;
  /**
   * Switches to another track, with a fade when music is audible.
   * @param track - Public path of the incoming track.
   * @param durationMs - Length of the crossfade.
   */
  crossfadeTo(track: string, durationMs?: number): void;
  /**
   * Plays the music again if it should be audible but silently is not, e.g. because a
   * resume() was refused during an interruption. Safe to call at any time.
   */
  retry(): void;
  /**
   * Warms up a track that will be needed soon, so the later crossfade starts without delay.
   * @param track - Public path of the upcoming track.
   */
  preload(track: string): void;
  /**
   * Eases the volume to `level` times normal, to make room for voice lines.
   * @param level - 1 for normal volume, below 1 to duck.
   * @param rampMs - Time to reach it; 0 jumps there.
   */
  duck(level: number, rampMs: number): void;
  /** Stops and returns to the default track, for a game restart. */
  reset(): void;
  /** Stops and releases everything. */
  destroy(): void;
}

/** A decoded audio clip. Only its length is needed here. */
export interface MusicBuffer {
  readonly duration: number;
}

/** The scheduling surface of an AudioParam that music uses. */
export interface MusicParam {
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
}

/** Any audio node that can be wired to another. */
export interface MusicNode {
  connect(destination: MusicNode): unknown;
  disconnect(): void;
}

/** A gain node: one per playing track (crossfade) plus the music bus (volume and ducking). */
export interface MusicGainNode extends MusicNode {
  readonly gain: MusicParam;
}

/** A buffer source node; plays one decoded track in a loop. */
export interface MusicSourceNode extends MusicNode {
  buffer: MusicBuffer | null;
  loop: boolean;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

/** The subset of AudioContext the music player uses; the real AudioContext satisfies it. */
export interface MusicContext {
  readonly currentTime: number;
  /** "running", "suspended", "closed", or iOS's "interrupted". */
  readonly state: string;
  readonly destination: MusicNode;
  resume(): Promise<void>;
  /** Notifies when `state` changes (e.g. back to "running" after an interruption). */
  addEventListener(type: "statechange", listener: () => void): void;
  removeEventListener(type: "statechange", listener: () => void): void;
  /** Decodes compressed audio bytes. Detaches (consumes) the buffer it is given. */
  decodeAudioData(data: ArrayBuffer): Promise<MusicBuffer>;
  createGain(): MusicGainNode;
  createBufferSource(): MusicSourceNode;
}

/** Everything environment-specific the Web Audio player depends on, injected for tests. */
export interface MusicAudioEnv {
  /** The shared AudioContext, created on first use (which must be inside a user gesture). */
  getContext(): MusicContext;
  /**
   * Fetches the encoded bytes of one track. Rejects on network or HTTP errors, and with an
   * abort error when `signal` fires; it never needs the AudioContext, so it is safe to call
   * before the first user gesture.
   * @param url - Public path of the track.
   * @param signal - Aborts the request when the track is no longer wanted.
   */
  fetchBytes(url: string, signal: AbortSignal): Promise<ArrayBuffer>;
  /**
   * Runs `fn` once after `ms` of wall-clock time.
   * @returns A function that cancels it.
   */
  setTimer(fn: () => void, ms: number): () => void;
}
