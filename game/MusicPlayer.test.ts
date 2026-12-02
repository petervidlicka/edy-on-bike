/**
 * Unit tests for the Web Audio MusicPlayer, driven through a hand-written fake of the audio
 * environment: it records nodes, scheduled gain ramps, starts and stops, lets a test resolve
 * decodes one by one, and advances the audio clock and timers together.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicPlayer } from "./MusicPlayer";
import type {
  MusicAudioEnv,
  MusicBuffer,
  MusicContext,
  MusicGainNode,
  MusicNode,
  MusicParam,
  MusicSourceNode,
} from "./MusicTypes";

const SUBURBAN = "/music.mp3";
const DUBAI = "/music-dubai.mp3";
const AUSTRIA = "/music-austria.mp3";
const TRACK_SECONDS = 90;
const BUS_VOLUME = 0.45;

interface GainEvent {
  kind: "set" | "ramp";
  value: number;
  time: number;
}

/** An AudioParam that records its schedule and can be evaluated at any audio time. */
class FakeParam implements MusicParam {
  readonly events: GainEvent[] = [];
  constructor(private readonly initial: number) {}

  setValueAtTime(value: number, time: number): void {
    this.events.push({ kind: "set", value, time });
  }

  linearRampToValueAtTime(value: number, time: number): void {
    this.events.push({ kind: "ramp", value, time });
  }

  cancelScheduledValues(time: number): void {
    for (let i = this.events.length - 1; i >= 0; i--) {
      if (this.events[i].time >= time) this.events.splice(i, 1);
    }
  }

  valueAt(time: number): number {
    const sorted = [...this.events].sort((a, b) => a.time - b.time);
    let current = { value: this.initial, time: 0 };
    for (const event of sorted) {
      if (event.time <= time) {
        current = { value: event.value, time: event.time };
        continue;
      }
      if (event.kind === "ramp") {
        return current.value + ((event.value - current.value) * (time - current.time)) / (event.time - current.time);
      }
      break;
    }
    return current.value;
  }
}

class FakeNode implements MusicNode {
  outputs: MusicNode[] = [];
  disconnected = false;
  connect(destination: MusicNode): void {
    this.outputs.push(destination);
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

class FakeGain extends FakeNode implements MusicGainNode {
  readonly gain = new FakeParam(1);
}

class FakeSource extends FakeNode implements MusicSourceNode {
  buffer: MusicBuffer | null = null;
  loop = false;
  starts: Array<{ when: number; offset: number }> = [];
  stopped = false;
  start(when = 0, offset = 0): void {
    this.starts.push({ when, offset });
  }
  stop(): void {
    this.stopped = true;
  }
  get started(): boolean {
    return this.starts.length > 0;
  }
  get sounding(): boolean {
    return this.started && !this.stopped;
  }
}

class FakeContext implements MusicContext {
  currentTime = 0;
  state = "running";
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  readonly sources: FakeSource[] = [];
  resumeCalls = 0;

  resume(): Promise<void> {
    this.resumeCalls++;
    this.state = "running";
    return Promise.resolve();
  }

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
}

interface PendingLoad {
  url: string;
  resolve(seconds?: number): void;
  reject(error: Error): void;
}

interface Timer {
  at: number;
  fn: () => void;
  cancelled: boolean;
}

/** The fake audio environment plus helpers to drive and inspect it. */
class Harness implements MusicAudioEnv {
  readonly ctx = new FakeContext();
  readonly loads: PendingLoad[] = [];
  readonly timers: Timer[] = [];
  contextRequests = 0;

  getContext(): MusicContext {
    this.contextRequests++;
    return this.ctx;
  }

  load(url: string): Promise<MusicBuffer> {
    return new Promise((resolve, reject) => {
      this.loads.push({
        url,
        resolve: (seconds = TRACK_SECONDS) => resolve({ duration: seconds }),
        reject,
      });
    });
  }

  setTimer(fn: () => void, ms: number): () => void {
    const timer: Timer = { at: this.ctx.currentTime * 1000 + ms, fn, cancelled: false };
    this.timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  }

  /** Requests made so far for a track. */
  loadsOf(url: string): PendingLoad[] {
    return this.loads.filter((load) => load.url === url);
  }

  /** Resolves every outstanding request for a track, then lets the player react. */
  async resolve(url: string, seconds = TRACK_SECONDS): Promise<void> {
    for (const load of this.loadsOf(url)) load.resolve(seconds);
    await flush();
  }

  /** Moves the audio clock forward, firing due timers on the way. */
  async advance(ms: number): Promise<void> {
    const target = this.ctx.currentTime * 1000 + ms;
    for (;;) {
      const due = this.timers
        .filter((timer) => !timer.cancelled && timer.at <= target)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.ctx.currentTime = Math.max(this.ctx.currentTime, due.at / 1000);
      due.cancelled = true;
      due.fn();
    }
    this.ctx.currentTime = target / 1000;
    await flush();
  }

  get pendingTimers(): number {
    return this.timers.filter((timer) => !timer.cancelled).length;
  }

  get soundingSources(): FakeSource[] {
    return this.ctx.sources.filter((source) => source.sounding);
  }

  /** The source that plays a given decoded track, newest first. */
  get lastSource(): FakeSource {
    return this.ctx.sources[this.ctx.sources.length - 1];
  }

  /** Loudness of a source right now: its own gain times the bus gain. */
  levelOf(source: FakeSource): number {
    const gain = source.outputs[0] as FakeGain;
    const bus = gain.outputs[0] as FakeGain;
    const now = this.ctx.currentTime;
    return gain.gain.valueAt(now) * bus.gain.valueAt(now);
  }

  get bus(): FakeGain {
    const gain = this.ctx.sources[0]?.outputs[0] as FakeGain | undefined;
    return gain?.outputs[0] as FakeGain;
  }

  /** Starts a player and lets its first track decode and play. */
  async startPlaying(player: MusicPlayer, track = SUBURBAN): Promise<void> {
    player.start();
    await flush();
    await this.resolve(track);
  }
}

/** Lets resolved promises (decodes, context resumes) run their continuations. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("MusicPlayer", () => {
  let env: Harness;
  let music: MusicPlayer;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    env = new Harness();
    music = new MusicPlayer(env);
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe("start", () => {
    it("plays the current track from the beginning, looping, through gain nodes into the bus and destination", async () => {
      await env.startPlaying(music);

      expect(env.loads.map((l) => l.url)).toEqual([SUBURBAN]);
      const [source] = env.soundingSources;
      expect(source.loop).toBe(true);
      expect(source.starts).toEqual([{ when: 0, offset: 0 }]);
      const trackGain = source.outputs[0] as FakeGain;
      const bus = trackGain.outputs[0] as FakeGain;
      expect(bus.outputs).toEqual([env.ctx.destination]);
      expect(env.levelOf(source)).toBeCloseTo(BUS_VOLUME);
    });

    it("does nothing when already playing", async () => {
      await env.startPlaying(music);
      music.start();
      await flush();

      expect(env.ctx.sources).toHaveLength(1);
      expect(env.loads).toHaveLength(1);
    });

    it("loads and plays nothing while muted, until unmuted", async () => {
      music.setMuted(true);
      music.start();
      await flush();

      expect(env.loads).toHaveLength(0);
      expect(env.contextRequests).toBe(0);
      expect(env.ctx.sources).toHaveLength(0);

      music.setMuted(false);
      await flush();
      await env.resolve(SUBURBAN);
      expect(env.soundingSources).toHaveLength(1);
    });
  });

  describe("mute", () => {
    it("silences the music and brings the same track back when unmuted", async () => {
      await env.startPlaying(music);
      music.setMuted(true);
      expect(env.soundingSources).toHaveLength(0);

      music.setMuted(false);
      await flush();
      expect(env.soundingSources).toHaveLength(1);
      expect(env.loadsOf(SUBURBAN)).toHaveLength(1);
    });

    it("plays the new track from the start after a biome change while muted", async () => {
      await env.startPlaying(music);
      await env.advance(20_000);
      music.setMuted(true);
      music.crossfadeTo(DUBAI, 3000);
      expect(env.loadsOf(DUBAI)).toHaveLength(0);

      music.setMuted(false);
      await flush();
      await env.resolve(DUBAI);

      const [source] = env.soundingSources;
      expect(env.soundingSources).toHaveLength(1);
      expect(source.buffer).not.toBeNull();
      expect(source.starts[0].offset).toBe(0);
      expect(env.loadsOf(DUBAI)).toHaveLength(1);
    });

    it("does not start any music while the game is paused", async () => {
      await env.startPlaying(music);
      music.pause();
      music.setMuted(true);
      music.setMuted(false);
      music.crossfadeTo(DUBAI, 3000);
      await flush();
      await env.resolve(DUBAI);
      expect(env.soundingSources).toHaveLength(0);

      music.resume();
      await flush();
      await env.resolve(DUBAI);
      expect(env.soundingSources).toHaveLength(1);
    });
  });

  describe("pause and resume", () => {
    it("stops sound on pause and continues from the same position on resume", async () => {
      await env.startPlaying(music);
      await env.advance(12_000);
      music.pause();
      expect(env.soundingSources).toHaveLength(0);

      await env.advance(30_000); // time spent paused must not count
      music.resume();
      await flush();

      const resumed = env.lastSource;
      expect(resumed.sounding).toBe(true);
      expect(resumed.starts[0].offset).toBeCloseTo(12);
    });

    it("wraps the position around the loop point", async () => {
      await env.startPlaying(music);
      await env.advance(100_000); // 90 s track: 10 s into the second pass
      music.pause();
      music.resume();
      await flush();

      expect(env.lastSource.starts[0].offset).toBeCloseTo(10);
    });

    it("finishes an in-progress crossfade so the outgoing track cannot continue", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      await env.advance(1000);
      expect(env.soundingSources).toHaveLength(2);

      music.pause();

      expect(env.soundingSources).toHaveLength(0);
      expect(env.pendingTimers).toBe(0);
      music.resume();
      await flush();
      await env.resolve(DUBAI);
      expect(env.soundingSources).toHaveLength(1);
      expect(env.loadsOf(DUBAI)).toHaveLength(1);
    });
  });

  describe("crossfadeTo", () => {
    it("only switches the track when not playing", async () => {
      music.crossfadeTo(DUBAI, 3000);
      await flush();
      expect(env.loads).toHaveLength(0);

      await env.startPlaying(music, DUBAI);
      expect(env.loads.map((l) => l.url)).toEqual([DUBAI]);
      expect(env.soundingSources).toHaveLength(1);
    });

    it("only switches the track when muted", async () => {
      await env.startPlaying(music);
      music.setMuted(true);
      music.crossfadeTo(DUBAI, 3000);
      await flush();

      expect(env.loadsOf(DUBAI)).toHaveLength(0);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("only switches the track when paused", async () => {
      await env.startPlaying(music);
      music.pause();
      music.crossfadeTo(AUSTRIA, 3000);
      await flush();

      expect(env.loadsOf(AUSTRIA)).toHaveLength(0);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("fades the old track out and the new one in, then stops the old one", async () => {
      await env.startPlaying(music);
      const oldSource = env.lastSource;
      await env.advance(5000);

      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      const newSource = env.lastSource;
      expect(newSource).not.toBe(oldSource);
      expect(newSource.starts[0].offset).toBe(0);

      await env.advance(1500);
      expect(env.levelOf(oldSource)).toBeCloseTo(BUS_VOLUME * 0.5);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME * 0.5);

      await env.advance(1500);
      expect(oldSource.stopped).toBe(true);
      expect(newSource.sounding).toBe(true);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME);
      expect(env.pendingTimers).toBe(0);
    });

    it("completes a running crossfade immediately when another one arrives", async () => {
      await env.startPlaying(music);
      const first = env.lastSource;
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      const second = env.lastSource;
      await env.advance(1000);

      music.crossfadeTo(AUSTRIA, 3000);
      expect(first.stopped).toBe(true);
      expect(second.sounding).toBe(true);
      expect(env.levelOf(second)).toBeCloseTo(BUS_VOLUME);

      await env.resolve(AUSTRIA);
      await env.advance(3000);
      expect(second.stopped).toBe(true);
      expect(env.soundingSources).toEqual([env.lastSource]);
    });

    it("fades the old track out on time even when the new one is still decoding, and starts it when ready", async () => {
      await env.startPlaying(music);
      const oldSource = env.lastSource;

      music.crossfadeTo(DUBAI, 3000);
      await env.advance(3500);
      expect(oldSource.stopped).toBe(true);
      expect(env.soundingSources).toHaveLength(0);

      await env.resolve(DUBAI);
      const newSource = env.lastSource;
      expect(newSource.sounding).toBe(true);
      expect(env.levelOf(newSource)).toBeCloseTo(0);
      await env.advance(500);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME);
    });

    it("joins the fade in progress when the new track arrives partway through", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      await env.advance(1000);
      await env.resolve(DUBAI);
      const newSource = env.lastSource;

      expect(env.levelOf(newSource)).toBeCloseTo(0);
      await env.advance(2000);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME);
      expect(env.soundingSources).toEqual([newSource]);
    });

    it("ignores a decode that resolves after a newer crossfade replaced it", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      music.crossfadeTo(AUSTRIA, 3000);
      await env.resolve(AUSTRIA);
      await env.resolve(DUBAI);

      expect(env.soundingSources).toHaveLength(1);
      expect(env.lastSource.buffer).not.toBeNull();
      expect(env.ctx.sources.filter((s) => s.sounding)).toHaveLength(1);
      expect(env.loadsOf(AUSTRIA)).toHaveLength(1);
    });
  });

  describe("loading and memory", () => {
    it("uses a preloaded track without decoding again and plays it as soon as the crossfade starts", async () => {
      await env.startPlaying(music);
      music.preload(DUBAI);
      music.preload(DUBAI);
      await env.resolve(DUBAI);
      expect(env.loadsOf(DUBAI)).toHaveLength(1);

      music.crossfadeTo(DUBAI, 3000);
      await flush();

      expect(env.loadsOf(DUBAI)).toHaveLength(1);
      expect(env.soundingSources).toHaveLength(2);
    });

    it("releases the outgoing buffer after the crossfade and a preload it does not need", async () => {
      await env.startPlaying(music);
      music.preload(AUSTRIA);
      await env.resolve(AUSTRIA);
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      await env.advance(3000);

      // Neither the outgoing suburban track nor the unused austria preload is still held
      music.crossfadeTo(SUBURBAN, 3000);
      music.crossfadeTo(AUSTRIA, 3000);
      expect(env.loadsOf(SUBURBAN)).toHaveLength(2);
      expect(env.loadsOf(AUSTRIA)).toHaveLength(2);
    });

    it("does not keep a preload that finishes decoding after it stopped being wanted", async () => {
      await env.startPlaying(music);
      music.preload(AUSTRIA);
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      music.crossfadeTo(SUBURBAN, 1000);
      await env.resolve(AUSTRIA); // arrives late; nobody wants it any more
      await env.resolve(SUBURBAN);
      await env.advance(1000);

      music.crossfadeTo(AUSTRIA, 3000);
      expect(env.loadsOf(AUSTRIA)).toHaveLength(2);
    });

    it("does not preload while stopped or muted", async () => {
      music.preload(DUBAI);
      music.start();
      music.setMuted(true);
      music.preload(DUBAI);
      await flush();
      expect(env.loadsOf(DUBAI)).toHaveLength(0);
    });

    it("warns once naming the track and stays silent when a track cannot be loaded", async () => {
      music.start();
      await flush();
      env.loads[0].reject(new Error("HTTP 404"));
      await flush();

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(SUBURBAN);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("still fades the old track out when the incoming track fails to load", async () => {
      await env.startPlaying(music);
      const oldSource = env.lastSource;
      music.crossfadeTo(DUBAI, 3000);
      env.loadsOf(DUBAI)[0].reject(new Error("decode failed"));
      await env.advance(3000);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(DUBAI);
      expect(oldSource.stopped).toBe(true);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("warns instead of throwing when there is no audio context", () => {
      const broken: MusicAudioEnv = {
        getContext: () => {
          throw new Error("no AudioContext");
        },
        load: env.load.bind(env),
        setTimer: env.setTimer.bind(env),
      };
      const player = new MusicPlayer(broken);
      expect(() => player.start()).not.toThrow();
    });
  });

  describe("audio context state", () => {
    it.each(["suspended", "interrupted"])("resumes a %s context and plays once it is running", async (state) => {
      env.ctx.state = state;
      await env.startPlaying(music);

      expect(env.ctx.resumeCalls).toBe(1);
      expect(env.soundingSources).toHaveLength(1);
    });
  });

  describe("stop, reset and destroy", () => {
    it("stop leaves nothing playing and no timers, and a late decode cannot start audio", async () => {
      music.start();
      await flush();
      music.stop();
      await env.resolve(SUBURBAN);
      expect(env.ctx.sources).toHaveLength(0);

      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      music.stop();
      await env.resolve(DUBAI);
      await env.advance(10_000);
      expect(env.soundingSources).toHaveLength(0);
      expect(env.pendingTimers).toBe(0);
    });

    it("restarts the current track from the beginning after stop", async () => {
      await env.startPlaying(music);
      await env.advance(30_000);
      music.stop();
      music.start();
      await flush();

      expect(env.lastSource.sounding).toBe(true);
      expect(env.lastSource.starts[0].offset).toBe(0);
    });

    it("reset goes back to the default track", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      music.reset();
      expect(env.soundingSources).toHaveLength(0);
      expect(env.pendingTimers).toBe(0);

      music.start();
      await flush();
      await env.resolve(SUBURBAN);
      expect(env.soundingSources).toHaveLength(1);
      expect(env.loadsOf(DUBAI)).toHaveLength(1);
      expect(env.loads[env.loads.length - 1].url).toBe(SUBURBAN);
    });

    it("destroy releases everything and blocks pending loads from starting audio", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      music.destroy();
      await env.resolve(DUBAI);
      await env.advance(10_000);

      expect(env.soundingSources).toHaveLength(0);
      expect(env.pendingTimers).toBe(0);
      expect(env.bus.disconnected).toBe(true);

      music.start();
      await flush();
      expect(env.soundingSources).toHaveLength(0);
    });
  });

  describe("duck", () => {
    it("eases the bus down over the ramp and back up", async () => {
      await env.startPlaying(music);
      const source = env.lastSource;

      music.duck(0.5, 100);
      await env.advance(50);
      expect(env.levelOf(source)).toBeCloseTo(BUS_VOLUME * 0.75);
      await env.advance(50);
      expect(env.levelOf(source)).toBeCloseTo(BUS_VOLUME * 0.5);

      music.duck(1, 300);
      await env.advance(150);
      expect(env.levelOf(source)).toBeCloseTo(BUS_VOLUME * 0.75);
      await env.advance(150);
      expect(env.levelOf(source)).toBeCloseTo(BUS_VOLUME);
    });

    it("jumps when the ramp is 0", async () => {
      await env.startPlaying(music);
      music.duck(0.3, 0);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME * 0.3);
    });

    it("starts from the level reached when a new duck interrupts a ramp", async () => {
      await env.startPlaying(music);
      music.duck(0.5, 100);
      await env.advance(50);
      music.duck(1, 100);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME * 0.75);
    });

    it("applies on the bus, so it composes with a crossfade and survives track changes", async () => {
      await env.startPlaying(music);
      const oldSource = env.lastSource;
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      const newSource = env.lastSource;
      await env.advance(1500);

      music.duck(0.5, 0);
      expect(env.levelOf(oldSource)).toBeCloseTo(BUS_VOLUME * 0.5 * 0.5);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME * 0.5 * 0.5);

      await env.advance(1500);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME * 0.5);

      music.crossfadeTo(AUSTRIA, 3000);
      await env.resolve(AUSTRIA);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(0);
      await env.advance(3000);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME * 0.5);
    });

    it("is applied to the bus created later when ducked before music plays", async () => {
      music.duck(0.5, 100);
      await env.startPlaying(music);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME * 0.5);
    });
  });
});
