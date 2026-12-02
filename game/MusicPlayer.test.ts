/**
 * Unit tests for the Web Audio MusicPlayer, driven through a hand-written fake of the audio
 * environment: it records nodes, scheduled gain ramps, starts and stops, mirrors the real
 * split between fetching bytes (abortable, no context) and decoding (needs the context), lets
 * a test settle each fetch and decode, and advances the audio clock and timers together.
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
const TOKYO = "/music-tokyo.m4a";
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
  get sounding(): boolean {
    return this.starts.length > 0 && !this.stopped;
  }
}

interface PendingDecode {
  url: string;
  settled: boolean;
  resolve(seconds: number): void;
  reject(error: Error): void;
}

class FakeContext implements MusicContext {
  currentTime = 0;
  state = "running";
  readonly destination = new FakeNode();
  readonly sources: FakeSource[] = [];
  readonly decodes: PendingDecode[] = [];
  resumeCalls = 0;
  /** How resume() behaves: settle at once, reject, or stay pending until finishResume(). */
  resumeMode: "resolve" | "reject" | "pending" = "resolve";
  private pendingResume: (() => void) | null = null;

  constructor(private readonly urlOfBytes: WeakMap<ArrayBuffer, string>) {}

  resume(): Promise<void> {
    this.resumeCalls++;
    if (this.resumeMode === "reject") return Promise.reject(new Error("resume refused"));
    if (this.resumeMode === "pending") {
      return new Promise((resolve) => {
        this.pendingResume = () => {
          this.state = "running";
          resolve();
        };
      });
    }
    this.state = "running";
    return Promise.resolve();
  }

  finishResume(): void {
    this.pendingResume?.();
  }

  decodeAudioData(bytes: ArrayBuffer): Promise<MusicBuffer> {
    const url = this.urlOfBytes.get(bytes) ?? "unknown";
    return new Promise((resolve, reject) => {
      const decode: PendingDecode = {
        url,
        settled: false,
        resolve: (seconds) => {
          decode.settled = true;
          resolve({ duration: seconds });
        },
        reject: (error) => {
          decode.settled = true;
          reject(error);
        },
      };
      this.decodes.push(decode);
    });
  }

  createGain(): FakeGain {
    return new FakeGain();
  }

  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
}

interface PendingFetch {
  url: string;
  signal: AbortSignal;
  settled: boolean;
  aborted: boolean;
  resolve(): void;
  reject(error: Error): void;
}

interface Timer {
  at: number;
  fn: () => void;
  cancelled: boolean;
}

/** The fake audio environment plus helpers to drive and inspect it. */
class Harness implements MusicAudioEnv {
  private readonly urlOfBytes = new WeakMap<ArrayBuffer, string>();
  readonly ctx = new FakeContext(this.urlOfBytes);
  readonly fetches: PendingFetch[] = [];
  readonly timers: Timer[] = [];
  contextRequests = 0;
  noContext = false;

  getContext(): MusicContext {
    this.contextRequests++;
    if (this.noContext) throw new Error("no AudioContext");
    return this.ctx;
  }

  fetchBytes(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const fetch: PendingFetch = {
        url,
        signal,
        settled: false,
        aborted: false,
        resolve: () => {
          fetch.settled = true;
          const bytes = new ArrayBuffer(8);
          this.urlOfBytes.set(bytes, url);
          resolve(bytes);
        },
        reject: (error) => {
          fetch.settled = true;
          reject(error);
        },
      };
      signal.addEventListener("abort", () => {
        if (fetch.settled) return;
        fetch.aborted = true;
        fetch.reject(new Error("AbortError"));
      });
      this.fetches.push(fetch);
    });
  }

  setTimer(fn: () => void, ms: number): () => void {
    const timer: Timer = { at: this.ctx.currentTime * 1000 + ms, fn, cancelled: false };
    this.timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  }

  fetchesOf(url: string): PendingFetch[] {
    return this.fetches.filter((fetch) => fetch.url === url);
  }

  /** Decodes that actually started for a track. */
  decodesOf(url: string): PendingDecode[] {
    return this.ctx.decodes.filter((decode) => decode.url === url);
  }

  /** Settles the open fetches of a track, then its decodes, letting the player react after each. */
  async resolve(url: string, seconds = TRACK_SECONDS): Promise<void> {
    for (const fetch of this.fetchesOf(url)) if (!fetch.settled) fetch.resolve();
    await flush();
    for (const decode of this.decodesOf(url)) if (!decode.settled) decode.resolve(seconds);
    await flush();
  }

  /** Fails the open fetches of a track. */
  async failFetch(url: string): Promise<void> {
    for (const fetch of this.fetchesOf(url)) if (!fetch.settled) fetch.reject(new Error("HTTP 404"));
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

  /** Starts a player and lets its first track download, decode and play. */
  async startPlaying(player: MusicPlayer, track = SUBURBAN): Promise<void> {
    player.start();
    await flush();
    await this.resolve(track);
  }
}

/** Lets settled promises (fetches, decodes, context resumes) run their continuations. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("MusicPlayer", () => {
  let env: Harness;
  let music: MusicPlayer;
  let warn: ReturnType<typeof vi.spyOn>;
  let unhandled: unknown[];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    env = new Harness();
    music = new MusicPlayer(env);
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    unhandled = [];
    process.on("unhandledRejection", onUnhandled);
  });

  afterEach(async () => {
    await flush();
    process.off("unhandledRejection", onUnhandled);
    warn.mockRestore();
    expect(unhandled).toEqual([]);
  });

  describe("start", () => {
    it("plays the current track from the beginning, looping, through gain nodes into the bus and destination", async () => {
      await env.startPlaying(music);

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
      expect(env.ctx.decodes).toHaveLength(1);
    });

    it("decodes and plays nothing while muted, until unmuted", async () => {
      music.setMuted(true);
      music.start();
      await flush();

      expect(env.ctx.decodes).toHaveLength(0);
      expect(env.contextRequests).toBe(0);
      expect(env.ctx.sources).toHaveLength(0);

      music.setMuted(false);
      await flush();
      await env.resolve(SUBURBAN);
      expect(env.soundingSources).toHaveLength(1);
    });

    it("starts fetching the default track when created, without a context or a decode", () => {
      expect(env.fetchesOf(SUBURBAN)).toHaveLength(1);
      expect(env.contextRequests).toBe(0);
      expect(env.ctx.decodes).toHaveLength(0);
    });

    it("reuses the prefetched bytes instead of fetching again", async () => {
      await env.startPlaying(music);
      expect(env.fetchesOf(SUBURBAN)).toHaveLength(1);
      expect(env.decodesOf(SUBURBAN)).toHaveLength(1);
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
      expect(env.decodesOf(SUBURBAN)).toHaveLength(1);
    });

    it("continues from the position at mute on unmute", async () => {
      await env.startPlaying(music);
      await env.advance(12_000);
      music.setMuted(true);
      await env.advance(20_000);
      music.setMuted(false);
      await flush();

      expect(env.lastSource.starts[0].offset).toBeCloseTo(12);
    });

    it("plays the new track from the start after a biome change while muted", async () => {
      await env.startPlaying(music);
      await env.advance(20_000);
      music.setMuted(true);
      music.crossfadeTo(DUBAI, 3000);
      expect(env.fetchesOf(DUBAI)).toHaveLength(0);

      music.setMuted(false);
      await flush();
      await env.resolve(DUBAI);

      expect(env.soundingSources).toHaveLength(1);
      expect(env.lastSource.starts[0].offset).toBe(0);
      expect(env.decodesOf(DUBAI)).toHaveLength(1);
    });

    it("keeps a duck across mute and unmute", async () => {
      await env.startPlaying(music);
      music.duck(0.5, 0);
      music.setMuted(true);
      music.setMuted(false);
      await flush();

      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME * 0.5);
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

      expect(env.lastSource.sounding).toBe(true);
      expect(env.lastSource.starts[0].offset).toBeCloseTo(12);
    });

    it("wraps the position around the loop point", async () => {
      await env.startPlaying(music);
      await env.advance(100_000); // 90 s track: 10 s into the second pass
      music.pause();
      music.resume();
      await flush();

      expect(env.lastSource.starts[0].offset).toBeCloseTo(10);
    });

    it("keeps a duck across pause and resume", async () => {
      await env.startPlaying(music);
      music.duck(0.5, 0);
      music.pause();
      music.resume();
      await flush();

      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME * 0.5);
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
      expect(env.soundingSources).toHaveLength(1);
      expect(env.decodesOf(DUBAI)).toHaveLength(1);
    });
  });

  describe("crossfadeTo", () => {
    it("only switches the track when not playing", async () => {
      music.crossfadeTo(DUBAI, 3000);
      await flush();
      expect(env.ctx.decodes).toHaveLength(0);
      expect(env.fetchesOf(DUBAI)).toHaveLength(0);

      await env.startPlaying(music, DUBAI);
      expect(env.decodesOf(DUBAI)).toHaveLength(1);
      expect(env.soundingSources).toHaveLength(1);
    });

    it("only switches the track when muted", async () => {
      await env.startPlaying(music);
      music.setMuted(true);
      music.crossfadeTo(DUBAI, 3000);
      await flush();

      expect(env.fetchesOf(DUBAI)).toHaveLength(0);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("only switches the track when paused", async () => {
      await env.startPlaying(music);
      music.pause();
      music.crossfadeTo(AUSTRIA, 3000);
      await flush();

      expect(env.fetchesOf(AUSTRIA)).toHaveLength(0);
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
      expect(env.levelOf(newSource)).toBeCloseTo(0);

      await env.advance(1500);
      expect(env.levelOf(oldSource)).toBeCloseTo(BUS_VOLUME * 0.5);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME * 0.5);

      await env.advance(1500);
      expect(oldSource.stopped).toBe(true);
      expect(newSource.sounding).toBe(true);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME);
      expect(env.pendingTimers).toBe(0);
    });

    it("silences a faded-in track before its source starts", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);

      const [first] = (env.lastSource.outputs[0] as FakeGain).gain.events;
      expect(first).toEqual({ kind: "set", value: 0, time: 0 });
    });

    it("fades the old track out on time even when the new one is still decoding, and fades it in when ready", async () => {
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
      await env.advance(250);
      expect(env.levelOf(newSource)).toBeCloseTo(BUS_VOLUME);
    });

    it("joins the fade window in progress when the new track arrives partway through", async () => {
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

    it("wraps up a crossfade in progress with a short fade, and fades the new incoming track from the real level", async () => {
      await env.startPlaying(music);
      const first = env.lastSource;
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      const second = env.lastSource;
      await env.advance(1000);
      const firstBefore = env.levelOf(first);
      const secondBefore = env.levelOf(second);
      expect(firstBefore).toBeCloseTo(BUS_VOLUME * (2 / 3));
      expect(secondBefore).toBeCloseTo(BUS_VOLUME / 3);

      music.crossfadeTo(AUSTRIA, 3000);
      // Nothing jumps: both continue from where they were
      expect(env.levelOf(first)).toBeCloseTo(firstBefore);
      expect(env.levelOf(second)).toBeCloseTo(secondBefore);

      await env.advance(100);
      expect(first.stopped).toBe(true); // short fade done: silent and stopped
      expect(env.levelOf(second)).toBeCloseTo((BUS_VOLUME / 3) * (1 - 0.1 / 3));

      await env.resolve(AUSTRIA);
      const third = env.lastSource;
      expect(env.levelOf(third)).toBeCloseTo(0);
      await env.advance(2900);
      expect(second.stopped).toBe(true);
      expect(env.levelOf(third)).toBeCloseTo(BUS_VOLUME);
      expect(env.soundingSources).toEqual([third]);
    });

    it("does not cut or jump anything when a second crossfade arrives while the first track is still decoding", async () => {
      await env.startPlaying(music);
      const first = env.lastSource;
      music.crossfadeTo(DUBAI, 3000); // never finishes decoding
      await env.advance(1000);
      const before = env.levelOf(first);

      music.crossfadeTo(AUSTRIA, 3000);
      expect(first.sounding).toBe(true);
      expect(env.levelOf(first)).toBeCloseTo(before);
      await env.advance(100);
      expect(first.stopped).toBe(true);

      await env.resolve(AUSTRIA);
      const incoming = env.lastSource;
      expect(env.levelOf(incoming)).toBeCloseTo(0); // never starts at full gain
      await env.advance(1000);
      expect(env.levelOf(incoming)).toBeGreaterThan(0);
      expect(env.levelOf(incoming)).toBeLessThan(BUS_VOLUME);
      expect(env.decodesOf(DUBAI)).toHaveLength(0);
    });

    it("does not make a late fade-in jump when a newer crossfade overtakes it", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      await env.advance(3500);
      await env.resolve(DUBAI);
      const late = env.lastSource;
      await env.advance(125); // halfway through its 0.25 s fade-in
      expect(env.levelOf(late)).toBeCloseTo(BUS_VOLUME * 0.5);

      music.crossfadeTo(AUSTRIA, 3000);
      expect(env.levelOf(late)).toBeCloseTo(BUS_VOLUME * 0.5);
      await env.advance(1500);
      expect(env.levelOf(late)).toBeCloseTo(BUS_VOLUME * 0.25);
    });

    it("starts the new track faded in when the first one was still decoding and nothing is sounding", async () => {
      music.start();
      await flush();
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);

      expect(env.soundingSources).toHaveLength(1);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(0);
      await env.advance(3000);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME);
    });
  });

  describe("loading and memory", () => {
    it("uses a preloaded track without decoding again and starts it as soon as the crossfade starts", async () => {
      await env.startPlaying(music);
      music.preload(DUBAI);
      music.preload(DUBAI);
      await env.resolve(DUBAI);
      expect(env.fetchesOf(DUBAI)).toHaveLength(1);

      music.crossfadeTo(DUBAI, 3000);
      await flush();

      expect(env.fetchesOf(DUBAI)).toHaveLength(1);
      expect(env.decodesOf(DUBAI)).toHaveLength(1);
      expect(env.soundingSources).toHaveLength(2);
    });

    it("keeps the preloaded track across a stop, so a revive can still crossfade into it", async () => {
      await env.startPlaying(music);
      music.preload(DUBAI);
      await env.resolve(DUBAI);

      music.stop();
      music.start();
      await flush();
      music.crossfadeTo(DUBAI, 3000);
      await flush();

      expect(env.decodesOf(DUBAI)).toHaveLength(1);
      expect(env.fetchesOf(DUBAI)).toHaveLength(1);
      expect(env.soundingSources).toHaveLength(2);
    });

    it("drops the preload on reset", async () => {
      await env.startPlaying(music);
      music.preload(DUBAI);
      await env.resolve(DUBAI);
      music.reset();
      music.start();
      await flush();
      music.crossfadeTo(DUBAI, 3000);

      expect(env.fetchesOf(DUBAI)).toHaveLength(2);
    });

    it("keeps the default track decoded across biome changes and resets", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      await env.advance(3000);
      music.crossfadeTo(SUBURBAN, 3000); // the lap back to the suburbs
      await flush();
      expect(env.soundingSources).toHaveLength(2);

      music.reset();
      music.start();
      await flush();
      expect(env.soundingSources).toHaveLength(1);
      expect(env.fetchesOf(SUBURBAN)).toHaveLength(1);
      expect(env.decodesOf(SUBURBAN)).toHaveLength(1);
    });

    it("releases the outgoing track after the crossfade and a preload it does not need", async () => {
      await env.startPlaying(music);
      music.preload(AUSTRIA);
      await env.resolve(AUSTRIA);
      music.crossfadeTo(DUBAI, 3000);
      await env.resolve(DUBAI);
      await env.advance(3000);

      // The unused austria preload and the dubai track (once it is no longer current) are not held
      music.crossfadeTo(AUSTRIA, 3000);
      await env.resolve(AUSTRIA);
      expect(env.decodesOf(AUSTRIA)).toHaveLength(2);
      await env.advance(3000);
      music.crossfadeTo(DUBAI, 3000);
      expect(env.fetchesOf(DUBAI)).toHaveLength(2);
    });

    it("does not keep a preload that finishes decoding after it stopped being wanted", async () => {
      await env.startPlaying(music);
      music.preload(AUSTRIA);
      await flush();
      music.crossfadeTo(DUBAI, 3000);
      expect(env.fetchesOf(AUSTRIA)[0].aborted).toBe(true);
      await env.resolve(DUBAI);
      await env.resolve(AUSTRIA);

      expect(env.decodesOf(AUSTRIA)).toHaveLength(0);
    });

    it("never decodes loads that a newer track superseded, and aborts their fetches", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      music.crossfadeTo(AUSTRIA, 3000);
      music.crossfadeTo(TOKYO, 3000);

      expect(env.fetchesOf(DUBAI)[0].aborted).toBe(true);
      expect(env.fetchesOf(AUSTRIA)[0].aborted).toBe(true);
      expect(env.fetchesOf(TOKYO)[0].aborted).toBe(false);
      await env.resolve(DUBAI);
      await env.resolve(AUSTRIA);
      await env.resolve(TOKYO);

      expect(env.decodesOf(DUBAI)).toHaveLength(0);
      expect(env.decodesOf(AUSTRIA)).toHaveLength(0);
      expect(env.decodesOf(TOKYO)).toHaveLength(1);
      expect(env.soundingSources.length).toBeLessThanOrEqual(2);
    });

    it("does not preload while stopped or muted", async () => {
      music.preload(DUBAI);
      music.start();
      music.setMuted(true);
      music.preload(DUBAI);
      await flush();
      expect(env.fetchesOf(DUBAI)).toHaveLength(0);
    });
  });

  describe("failures", () => {
    it("warns once naming the track and stays silent when a track cannot be loaded", async () => {
      music.start();
      await flush();
      await env.failFetch(SUBURBAN); // the prefetch
      await env.failFetch(SUBURBAN); // the load's own attempt

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(SUBURBAN);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("warns once when decoding fails", async () => {
      music.start();
      await flush();
      env.fetchesOf(SUBURBAN)[0].resolve();
      await flush();
      env.decodesOf(SUBURBAN)[0].reject(new Error("bad data"));
      await flush();

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(SUBURBAN);
    });

    it("tries again after a failed load when music is next asked for", async () => {
      music.start();
      await flush();
      await env.failFetch(SUBURBAN);
      await env.failFetch(SUBURBAN);
      expect(env.soundingSources).toHaveLength(0);

      music.setMuted(true);
      music.setMuted(false);
      await flush();
      await env.resolve(SUBURBAN);
      expect(env.soundingSources).toHaveLength(1);
    });

    it("still fades the old track out when the incoming track fails to load", async () => {
      await env.startPlaying(music);
      const oldSource = env.lastSource;
      music.crossfadeTo(DUBAI, 3000);
      await env.failFetch(DUBAI);
      await env.advance(3000);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(DUBAI);
      expect(oldSource.stopped).toBe(true);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("warns instead of throwing when there is no audio context", async () => {
      env.noContext = true;
      expect(() => music.start()).not.toThrow();
      await flush();

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(SUBURBAN);
    });
  });

  describe("audio context state", () => {
    it.each(["suspended", "interrupted"])("resumes a %s context and plays once it is running", async (state) => {
      env.ctx.state = state;
      await env.startPlaying(music);

      expect(env.ctx.resumeCalls).toBe(1);
      expect(env.soundingSources).toHaveLength(1);
    });

    it("warns once and stays silent when resume is refused, then plays when asked again", async () => {
      env.ctx.state = "suspended";
      env.ctx.resumeMode = "reject";
      await env.startPlaying(music);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(SUBURBAN);
      expect(env.soundingSources).toHaveLength(0);

      env.ctx.resumeMode = "resolve";
      music.setMuted(true);
      music.setMuted(false);
      await flush();
      expect(env.soundingSources).toHaveLength(1);
    });

    it("waits for a resume that is still pending, and ignores it if the music was stopped meanwhile", async () => {
      env.ctx.state = "suspended";
      env.ctx.resumeMode = "pending";
      await env.startPlaying(music);
      expect(env.soundingSources).toHaveLength(0);

      env.ctx.finishResume();
      await flush();
      expect(env.soundingSources).toHaveLength(1);

      music.stop();
      env.ctx.state = "suspended";
      music.start();
      await flush();
      music.stop();
      env.ctx.finishResume();
      await flush();
      expect(env.soundingSources).toHaveLength(0);
    });

    it("stays silent, without a warning, when the context is already closed", async () => {
      env.ctx.state = "closed";
      await env.startPlaying(music);

      expect(env.ctx.resumeCalls).toBe(0);
      expect(warn).not.toHaveBeenCalled();
      expect(env.soundingSources).toHaveLength(0);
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
      expect(env.soundingSources).toHaveLength(1);
      expect(env.decodesOf(DUBAI)).toHaveLength(1);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME);
    });

    it("reset during a crossfade whose incoming track is still decoding leaves nothing behind, and start plays the default", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      music.reset();
      await env.resolve(DUBAI);
      await env.advance(5000);
      expect(env.soundingSources).toHaveLength(0);
      expect(env.decodesOf(DUBAI)).toHaveLength(0);

      music.start();
      await flush();
      expect(env.soundingSources).toHaveLength(1);
      expect(env.lastSource.starts[0].offset).toBe(0);
      expect(env.levelOf(env.lastSource)).toBeCloseTo(BUS_VOLUME);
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

    it("destroy while a track is downloading aborts the fetch and never decodes or asks for a context", async () => {
      await env.startPlaying(music);
      music.crossfadeTo(DUBAI, 3000);
      music.preload(AUSTRIA);
      await flush();
      music.destroy();
      const requestsAtDestroy = env.contextRequests;

      expect(env.fetchesOf(DUBAI)[0].aborted).toBe(true);
      expect(env.fetchesOf(AUSTRIA)[0].aborted).toBe(true);
      await env.resolve(DUBAI);
      await env.resolve(AUSTRIA);

      expect(env.decodesOf(DUBAI)).toHaveLength(0);
      expect(env.decodesOf(AUSTRIA)).toHaveLength(0);
      expect(env.contextRequests).toBe(requestsAtDestroy);
      expect(env.soundingSources).toHaveLength(0);
    });

    it("destroy aborts the prefetch of the default track", () => {
      music.destroy();
      expect(env.fetchesOf(SUBURBAN)[0].aborted).toBe(true);
    });

    it("destroy while a track is decoding keeps its result out of the player", async () => {
      music.start();
      await flush();
      env.fetchesOf(SUBURBAN)[0].resolve();
      await flush();
      music.destroy();
      await env.resolve(SUBURBAN);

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
