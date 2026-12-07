/**
 * Rules for when Edy speaks: lines are not cut off by trick chatter, and trick chatter is
 * rate-limited so a run full of tricks does not get a shout after every jump.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceManager, type VoiceHost } from "./VoiceManager";

/** A buffer source whose end the test triggers by hand. */
interface FakeSource {
  buffer: unknown;
  playbackRate: { value: number };
  onended: (() => void) | null;
  connect: () => void;
  disconnect: () => void;
  start: () => void;
  stop: () => void;
}

let now = 0;
let sources: FakeSource[] = [];

function makeVoice(clipKeys: string[]): VoiceManager {
  const ctx = {
    destination: {},
    createBufferSource: (): FakeSource => {
      const source: FakeSource = {
        buffer: null,
        playbackRate: { value: 1 },
        onended: null,
        connect: () => {},
        disconnect: () => {},
        start: () => {},
        stop: () => {},
      };
      sources.push(source);
      return source;
    },
  };
  const host: VoiceHost = {
    getContext: () => ctx as unknown as AudioContext,
    isMuted: () => false,
    duckMusic: () => {},
  };
  // Random 0 always passes the chance roll, so the tests check the rules alone
  const voice = new VoiceManager(host, () => 0);
  // Skip the fetch/decode step: put one fake clip per key straight into the private map
  const clips = (voice as unknown as { clips: Map<string, unknown[]> }).clips;
  for (const key of clipKeys) clips.set(key, [{}]);
  return voice;
}

/** Ends the line currently playing, as the audio graph would. */
function finishLine(): void {
  sources[sources.length - 1].onended?.();
}

beforeEach(() => {
  now = 0;
  sources = [];
  vi.spyOn(performance, "now").mockImplementation(() => now);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("VoiceManager", () => {
  it("does not cut off the big-air line with the landing trick line", () => {
    const voice = makeVoice(["big-air", "big-trick"]);
    expect(voice.say("bigAir")).toBe(true);
    now = 900;
    expect(voice.say("bigTrick")).toBe(false);
    expect(sources).toHaveLength(1);
  });

  it("lets a crash cut off a line that is playing", () => {
    const voice = makeVoice(["big-air", "crash"]);
    voice.say("bigAir");
    now = 500;
    expect(voice.say("crash")).toBe(true);
  });

  it("allows only one trick shout per chatter cooldown, whatever the priority", () => {
    const voice = makeVoice(["clean-trick", "big-trick"]);
    expect(voice.say("cleanTrick")).toBe(true);
    finishLine();
    now = 3000;
    expect(voice.say("bigTrick")).toBe(false);
    now = 6500;
    expect(voice.say("bigTrick")).toBe(true);
  });

  it("says an important line right after the one playing instead of cutting it off", () => {
    const voice = makeVoice(["clean-trick", "biome-dubai"]);
    voice.say("cleanTrick");
    now = 300;
    expect(voice.say("biome", { variant: "dubai" })).toBe(false);
    expect(sources).toHaveLength(1);
    now = 900;
    finishLine();
    expect(sources).toHaveLength(2);
  });

  it("drops trick chatter that comes up while Edy is talking instead of queueing it", () => {
    const voice = makeVoice(["run-start", "big-trick"]);
    voice.say("runStart");
    now = 300;
    expect(voice.say("bigTrick")).toBe(false);
    finishLine();
    expect(sources).toHaveLength(1);
  });
});
