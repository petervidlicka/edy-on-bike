/**
 * Tests for SoundManager's AudioContext lifecycle: no context before the first sound, no
 * context after destroy(), and unlockAudio() resuming a context that is not running.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SoundManager } from "./SoundManager";

/** Just enough of an AudioContext for SoundManager.playJump and music start. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = "suspended";
  currentTime = 0;
  destination = {};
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

  createOscillator() {
    return {
      type: "sine",
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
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

  it("refuses to create a context after destroy and closes the existing one", () => {
    const sound = new SoundManager();
    sound.playJump();
    sound.destroy();
    expect(FakeAudioContext.instances[0].closed).toBe(true);

    expect(() => sound.playJump()).toThrow(/destroyed/);
    expect(FakeAudioContext.instances).toHaveLength(1);
  });
});
