/**
 * Tests for the iOS audio-session claim: set where `navigator.audioSession` exists, a no-op
 * everywhere else.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimGameAudioSession, GAME_AUDIO_SESSION_TYPE } from "./audioSession";

describe("claimGameAudioSession", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sets the configured category where the Audio Session API exists", () => {
    const audioSession = { type: "auto" };
    vi.stubGlobal("navigator", { audioSession });
    claimGameAudioSession();
    expect(audioSession.type).toBe(GAME_AUDIO_SESSION_TYPE);
    expect(GAME_AUDIO_SESSION_TYPE).toBe("playback");
  });

  it("does nothing where the API is missing", () => {
    vi.stubGlobal("navigator", {});
    expect(() => claimGameAudioSession()).not.toThrow();
  });

  it("does nothing without a navigator", () => {
    vi.stubGlobal("navigator", undefined);
    expect(() => claimGameAudioSession()).not.toThrow();
  });
});
