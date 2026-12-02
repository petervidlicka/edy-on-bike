/**
 * iOS audio-session category for the game. Safari 17+ exposes `navigator.audioSession`; with
 * no <audio> element playing (music now goes through Web Audio) WebKit may fall back to the
 * "ambient" category, which changes how the game behaves next to the silent switch and to
 * other apps' audio.
 */

/**
 * Which audio-session category the game asks for. Flip this to change the behaviour:
 * - "playback": the game stays audible with the ring/silent switch on silent and pauses
 *   other apps' audio. This is how it behaved when music was an <audio> element.
 * - "ambient": the silent switch silences the whole game, and other apps' audio keeps
 *   playing underneath (it mixes).
 */
export const GAME_AUDIO_SESSION_TYPE: AudioSessionCategory = "playback";

/** The categories of the Audio Session API that matter here. */
export type AudioSessionCategory = "auto" | "playback" | "transient" | "transient-solo" | "ambient" | "play-and-record";

/** Minimal shape of `navigator.audioSession` (not yet in the TypeScript DOM lib). */
interface AudioSessionApi {
  type: AudioSessionCategory;
}

/**
 * Claims the game's audio-session category. Call it when music is first started from a
 * user gesture. Does nothing where the API does not exist.
 * @example
 * claimGameAudioSession(); // then music.start()
 */
export function claimGameAudioSession(): void {
  if (typeof navigator === "undefined") return;
  const session = (navigator as Navigator & { audioSession?: AudioSessionApi }).audioSession;
  if (session) session.type = GAME_AUDIO_SESSION_TYPE;
}
