/**
 * Tests for SoundManager's AudioContext lifecycle: no context before the first sound, no
 * context after destroy(), and unlockAudio() resuming a context that is not running; plus
 * the trick sound effects (ramp launch, swoosh, landing thump, sketchy scrape).
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { SoundManager } from "./SoundManager";

/** A fake source node (oscillator or noise) that records start/stop calls. */
interface FakeSource {
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  buffer?: unknown;
}

/** Just enough of an AudioContext for SoundManager.playJump and music start. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = "suspended";
  currentTime = 0;
  destination = {};
  sampleRate = 8000;
  /** Every node a sound created, to assert what was scheduled and that every source stops. */
  oscillators: FakeSource[] = [];
  bufferSources: FakeSource[] = [];
  resumeCalls = 0;
  closed = false;

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  resume(): Promise<void> {
    this.resumeCalls++;
    this.state = "running";
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closed = true;
    this.state = "closed";
    return Promise.resolve();
  }

  addEventListener(): void {}
  removeEventListener(): void {}

  createOscillator(): FakeSource & Record<string, unknown> {
    const osc = {
      type: "sine",
      frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    this.oscillators.push(osc);
    return osc;
  }

  createBufferSource(): FakeSource & Record<string, unknown> {
    const source = { buffer: null as unknown, loop: false, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    this.bufferSources.push(source);
    return source;
  }

  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }

  createBiquadFilter() {
    return {
      type: "lowpass",
      frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      Q: { value: 0 },
      connect: vi.fn(),
    };
  }

  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn(), value: 1 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
  }
}

describe("SoundManager AudioContext lifecycle", () => {
  beforeEach(() => {
    FakeAudioContext.instances = [];
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    vi.stubGlobal("navigator", {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prefetches the first music track only when asked to", () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetchSpy);
    new SoundManager();
    expect(fetchSpy).not.toHaveBeenCalled();
    new SoundManager({ prefetchMusic: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String((fetchSpy.mock.calls[0] as unknown[])[0])).toBe("/music.mp3");
  });

  it("unlockAudio does not create the context earlier than the first sound", () => {
    const sound = new SoundManager();
    sound.unlockAudio();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it("unlockAudio resumes a context that is not running, and is a no-op once it runs", () => {
    const sound = new SoundManager();
    sound.playJump();
    const [ctx] = FakeAudioContext.instances;
    expect(ctx.resumeCalls).toBe(1); // creating the context resumes it, as before

    ctx.state = "interrupted";
    sound.unlockAudio();
    expect(ctx.resumeCalls).toBe(2);

    sound.unlockAudio();
    expect(ctx.resumeCalls).toBe(2);
  });

  it("is a silent no-op after destroy: nothing throws and no context is created", () => {
    const sound = new SoundManager();
    sound.playJump();
    sound.destroy();
    expect(FakeAudioContext.instances[0].closed).toBe(true);

    expect(() => {
      sound.playJump();
      sound.playCrash();
      sound.playSiren();
      sound.playRevive();
      sound.startMusic();
      sound.unlockAudio();
    }).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("warns once, not per sound, when resume is refused", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sound = new SoundManager();
    sound.playJump();
    const [ctx] = FakeAudioContext.instances;
    ctx.resume = () => Promise.reject(new Error("refused"));
    ctx.state = "suspended";
    sound.playJump();
    sound.playJump();
    sound.unlockAudio();
    await Promise.resolve();
    await Promise.resolve();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe("SoundManager trick sound effects", () => {
  const effects = [
    ["playRampLaunch", (sound: SoundManager) => sound.playRampLaunch()],
    ["playTrickSwoosh", (sound: SoundManager) => sound.playTrickSwoosh()],
    ["playLandThump", (sound: SoundManager) => sound.playLandThump()],
    ["playSketchyLanding", (sound: SoundManager) => sound.playSketchyLanding()],
  ] as const;

  /** Number of sources (oscillators and noise) the context has been asked to start. */
  function started(ctx: FakeAudioContext): number {
    return [...ctx.oscillators, ...ctx.bufferSources].filter((node) => node.start.mock.calls.length > 0).length;
  }

  beforeEach(() => {
    FakeAudioContext.instances = [];
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    vi.stubGlobal("navigator", {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(effects)("%s schedules sources that all stop on a schedule", (_name, play) => {
    const sound = new SoundManager();
    play(sound);
    const [ctx] = FakeAudioContext.instances;
    expect(started(ctx)).toBeGreaterThan(0);
    for (const node of [...ctx.oscillators, ...ctx.bufferSources]) {
      expect(node.stop).toHaveBeenCalledTimes(1);
      const stopAt = node.stop.mock.calls[0][0] as number;
      expect(stopAt).toBeGreaterThan(0);
      expect(stopAt).toBeLessThanOrEqual(0.4); // every effect is short
    }
  });

  it.each(effects)("%s is silent while SFX are muted, and does not create a context", (_name, play) => {
    const sound = new SoundManager();
    sound.setSfxMuted(true);
    play(sound);
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it.each(effects)("%s schedules nothing on an existing context while muted", (_name, play) => {
    const sound = new SoundManager();
    sound.playJump();
    const [ctx] = FakeAudioContext.instances;
    const before = ctx.oscillators.length + ctx.bufferSources.length;
    sound.setSfxMuted(true);
    play(sound);
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(before);
  });

  it.each(effects)("%s does nothing after destroy and creates no context", (_name, play) => {
    const sound = new SoundManager();
    sound.playJump();
    sound.destroy();
    const [ctx] = FakeAudioContext.instances;
    const before = ctx.oscillators.length + ctx.bufferSources.length;
    expect(() => play(sound)).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(before);
  });

  it("rate limits the trick swoosh by the context clock", () => {
    const sound = new SoundManager();
    sound.playTrickSwoosh();
    const [ctx] = FakeAudioContext.instances;
    expect(ctx.bufferSources).toHaveLength(1);

    ctx.currentTime = 0.05; // inside the gap: dropped
    sound.playTrickSwoosh();
    expect(ctx.bufferSources).toHaveLength(1);

    ctx.currentTime = 0.13; // past the gap: plays again
    sound.playTrickSwoosh();
    expect(ctx.bufferSources).toHaveLength(2);
  });

  it("reuses one cached noise buffer per length instead of allocating per call", () => {
    const sound = new SoundManager();
    sound.playRampLaunch();
    sound.playRampLaunch();
    const [ctx] = FakeAudioContext.instances;
    expect(ctx.bufferSources).toHaveLength(2);
    expect(ctx.bufferSources[0].buffer).toBe(ctx.bufferSources[1].buffer);
  });

  it("does not let a muted swoosh start the rate-limit clock", () => {
    const sound = new SoundManager();
    sound.setSfxMuted(true);
    sound.playTrickSwoosh();
    sound.setSfxMuted(false);
    sound.playTrickSwoosh();
    expect(FakeAudioContext.instances[0].bufferSources).toHaveLength(1);
  });
});

describe("SoundManager audio session", () => {
  let sets: string[];
  let warn: MockInstance<typeof console.warn>;

  /** Installs a navigator whose audioSession records every assignment of `type`. */
  function stubAudioSession(options: { initial?: string; throws?: boolean } = {}): void {
    let type = options.initial ?? "auto";
    const audioSession = {};
    Object.defineProperty(audioSession, "type", {
      get: () => type,
      set: (value: string) => {
        if (options.throws) throw new Error("InvalidStateError");
        sets.push(value);
        type = value;
      },
    });
    vi.stubGlobal("navigator", { audioSession });
  }

  beforeEach(() => {
    sets = [];
    FakeAudioContext.instances = [];
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
    vi.unstubAllGlobals();
  });

  it("claims the playback category when music starts audible", () => {
    stubAudioSession();
    new SoundManager().startMusic();
    expect(sets).toEqual(["playback"]);
  });

  it("does not claim it while music is muted", () => {
    stubAudioSession();
    const sound = new SoundManager();
    sound.setMusicMuted(true);
    sound.startMusic();
    expect(sets).toEqual([]);
  });

  it("claims it once music is unmuted and playing, and does not re-apply it on a revive", () => {
    stubAudioSession();
    const sound = new SoundManager();
    sound.setMusicMuted(true);
    sound.startMusic();
    sound.setMusicMuted(false);
    expect(sets).toEqual(["playback"]);

    sound.stopMusic(); // crash
    sound.startMusic(); // revive
    sound.setMusicMuted(true);
    sound.setMusicMuted(false);
    expect(sets).toEqual(["playback"]);
  });

  it("does not claim it when unmuting while no music is playing", () => {
    stubAudioSession();
    const sound = new SoundManager();
    sound.setMusicMuted(true);
    sound.setMusicMuted(false);
    expect(sets).toEqual([]);
  });

  it("leaves the category alone when it already matches", () => {
    stubAudioSession({ initial: "playback" });
    new SoundManager().startMusic();
    expect(sets).toEqual([]);
  });

  it("warns once and carries on when the setter throws", () => {
    stubAudioSession({ throws: true });
    const sound = new SoundManager();
    expect(() => sound.startMusic()).not.toThrow();
    sound.stopMusic();
    sound.startMusic();
    const sessionWarnings = warn.mock.calls.filter((call) => String(call[0]).includes("audio session"));
    expect(sessionWarnings).toHaveLength(1);
  });
});
