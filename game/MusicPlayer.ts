/**
 * Background music through Web Audio, so volume works on iOS (where HTMLAudioElement.volume
 * is read-only): crossfades between biome tracks, ducking under voice lines, mute and
 * pause/resume. Owned by SoundManager, which exposes it through its own music methods.
 *
 * Graph: AudioBufferSourceNode (looping) -> per-track GainNode (crossfade) -> one music bus
 * GainNode (base volume x duck level) -> destination. All fades are scheduled on the audio
 * clock; the only timer is the one that stops faded-out tracks.
 *
 * Memory: a decoded track is large (seconds x sample rate x 2 channels x 4 bytes, so about
 * 35 MB for a 90 s track at 48 kHz, about 57 MB for today's suburban file). Decoded buffers
 * kept: the default track (every run starts on it, so a restart or the lap back to the
 * suburbs needs no decode), the playing track and the announced next one. That is at most
 * three tracks (about 105 MB with the planned 90 s tracks) plus the outgoing one's source
 * until its crossfade ends. A track nobody wants any more has its fetch aborted and is
 * never decoded.
 */
import {
  DEFAULT_TRACK,
  MUSIC_VOLUME,
  type MusicAudioEnv,
  type MusicBuffer,
  type MusicContext,
  type MusicController,
  type MusicGainNode,
  type MusicSourceNode,
} from "./MusicTypes";

/** Shortest fade-in for a track that arrives after its crossfade window has closed. */
const LATE_FADE_IN_S = 0.25;
/** Fade used for a track that a newer crossfade overtakes: quick, but click-free. */
const SUPERSEDE_FADE_S = 0.08;
/** Slack when comparing a stop time with the audio clock. */
const CLOCK_EPSILON_S = 0.005;

/** A linear gain ramp, tracked so the level at any instant is known without reading AudioParam.value. */
interface Ramp {
  from: number;
  to: number;
  start: number;
  end: number;
}

/** The level a ramp has reached at audio time `time`. */
function rampLevel(ramp: Ramp, time: number): number {
  if (time >= ramp.end) return ramp.to;
  return ramp.from + ((ramp.to - ramp.from) * (time - ramp.start)) / (ramp.end - ramp.start);
}

/** A playing track: its source, its crossfade gain, and where in the track it started. */
interface Voice {
  readonly source: MusicSourceNode;
  readonly gain: MusicGainNode;
  /** AudioContext time at which the source was started. */
  readonly startedAt: number;
  /** Offset into the track, in seconds, at which it was started. */
  readonly offset: number;
  readonly duration: number;
  /** The gain schedule, so a new fade starts from the real current level. */
  ramp: Ramp;
  /** For a fading-out voice: audio time at which it is silent and gets stopped. */
  stopAt: number;
}

/** A track being fetched/decoded, and the handle that cancels it. */
interface PendingLoad {
  readonly promise: Promise<MusicBuffer | null>;
  readonly controller: AbortController;
}

/** A context that is running together with the decoded track to play on it. */
interface Ready {
  ctx: MusicContext;
  buffer: MusicBuffer;
}

/**
 * Web Audio music player. Behaves like the old element-based player (see MusicController)
 * but with volume control that works on every platform.
 *
 * State: `playing` (a run is on), `muted`, `paused`; sound is audible only when playing and
 * neither muted nor paused. Every change that makes pending work stale bumps `epoch`, so
 * a decode that resolves late can never start audio after stop/reset/destroy/pause/mute or
 * a newer crossfade.
 * @example
 * const music = new MusicPlayer(createWebAudioMusicEnv(() => ctx));
 * music.start();
 * music.preload("/music-dubai.mp3");   // ~10 s before the biome change
 * music.crossfadeTo("/music-dubai.mp3", 3000);
 */
export class MusicPlayer implements MusicController {
  private muted = false;
  private playing = false;
  /** True while the game is paused: unmute and biome changes must not start music then. */
  private paused = false;
  private destroyed = false;
  private currentTrack = DEFAULT_TRACK;
  /** Track announced by preload() that is expected to be played next. */
  private nextTrack: string | null = null;
  /** Seconds into `currentTrack` to continue from when it is next started. */
  private position = 0;
  /** Bumped by every operation that invalidates in-flight loads. */
  private epoch = 0;

  private ctx: MusicContext | null = null;
  private bus: MusicGainNode | null = null;
  /** The track the listener hears (the incoming one during a crossfade). */
  private active: Voice | null = null;
  /** Tracks fading out; stopped by the sweep timer once silent. */
  private retiring: Voice[] = [];
  private cancelSweep: (() => void) | null = null;

  private duckRamp: Ramp = { from: 1, to: 1, start: 0, end: 0 };
  private readonly buffers = new Map<string, MusicBuffer>();
  private readonly loads = new Map<string, PendingLoad>();
  /**
   * Encoded bytes of the default track, fetched at construction so the first run only pays
   * for the decode. Single use: decoding consumes (detaches) them and the reference is
   * dropped as soon as they are taken.
   */
  private defaultBytes: Promise<ArrayBuffer | null> | null = null;
  private readonly prefetchController = new AbortController();

  /**
   * @param env - Audio context, fetcher and timers; injected so tests can fake Web Audio.
   */
  constructor(private readonly env: MusicAudioEnv) {
    this.prefetchDefaultTrack();
  }

  private audible(): boolean {
    return this.playing && !this.muted && !this.paused;
  }

  /** Plays the current track from the beginning; does nothing if already playing, and loads nothing while muted. */
  start(): void {
    if (this.destroyed || this.playing) return;
    this.playing = true;
    this.paused = false;
    this.position = 0;
    if (this.muted) return;
    this.playCurrent();
  }

  /**
   * Stops the music and rewinds. Decoded buffers for the current and the announced next
   * track are kept, so a revive or restart does not decode again.
   */
  stop(): void {
    this.playing = false;
    this.paused = false;
    this.epoch++;
    this.killVoices();
    this.position = 0;
    this.pruneLoads();
  }

  /**
   * Silences the music and finishes any crossfade, so the outgoing track cannot continue
   * underneath. An AudioBufferSourceNode cannot pause, so the position is remembered and
   * resume() starts a new source there.
   */
  pause(): void {
    this.paused = true;
    this.silence();
  }

  /** Continues the current track from where pause() left it. */
  resume(): void {
    this.paused = false;
    if (this.playing && !this.muted) this.playCurrent();
  }

  /**
   * Mutes or unmutes. Muting stops the sources (saving CPU) and remembers the position;
   * unmuting plays `currentTrack`, which covers a run that started muted and a biome that
   * changed while muted.
   * @param muted - Whether the music should be silent.
   */
  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    if (muted) this.silence();
    else if (this.playing && !this.paused) this.playCurrent();
  }

  /**
   * Switches to another track. When music is not audible (not playing, muted or paused)
   * this only changes `currentTrack`; start/unmute/resume play it from the beginning. When
   * audible, whatever is sounding fades out over `durationMs` from its current level and
   * the new track always fades in; if the new track has not finished decoding, the old one
   * still fades out on time. Tracks already fading out from an earlier crossfade are
   * wrapped up with a short fade instead of being cut.
   * @param track - Public path of the incoming track.
   * @param durationMs - Length of the crossfade.
   */
  crossfadeTo(track: string, durationMs = 3000): void {
    if (this.destroyed) return;
    if (!this.audible()) {
      this.switchTrack(track);
      return;
    }
    if (track === this.currentTrack) return;
    const token = ++this.epoch;
    const ctx = this.ctx;
    const now = ctx ? ctx.currentTime : 0;
    const deadline = now + Math.max(durationMs, 0) / 1000;
    this.switchTrack(track);
    if (ctx) {
      for (const voice of this.retiring) {
        const end = Math.min(voice.stopAt, now + SUPERSEDE_FADE_S);
        this.fade(ctx, voice, 0, end);
        voice.stopAt = end;
      }
      if (this.active) this.retire(ctx, this.active, deadline);
      this.active = null;
      this.armSweep(); // the shortened stop times may be earlier than the armed timer
    }
    void this.playWhenReady(track, token, (ready) => this.startIncoming(ready, deadline));
  }

  /**
   * Starts fetching and decoding a track that will be needed soon, so the crossfade into it
   * does not wait for the decode. Does nothing while stopped or muted. The announced track
   * survives a stop (a crash followed by a revive) and is dropped by reset, destroy or any
   * track change.
   * @param track - Public path of the upcoming track.
   */
  preload(track: string): void {
    if (this.destroyed || !this.playing || this.muted || track === this.currentTrack) return;
    this.nextTrack = track;
    const ctx = this.contextOrWarn(track);
    if (ctx) void this.loadTrack(track, ctx);
  }

  /**
   * Eases the music to `level` times normal volume on the bus, so it composes with a
   * crossfade and survives track changes, pause and mute.
   * @param level - 1 for normal volume, below 1 to duck.
   * @param rampMs - Time to reach it; 0 jumps there.
   */
  duck(level: number, rampMs: number): void {
    const ctx = this.ctx;
    if (!this.bus || !ctx) {
      // No bus yet: the bus is created at this level when music first plays
      this.duckRamp = { from: level, to: level, start: 0, end: 0 };
      return;
    }
    const now = ctx.currentTime;
    const from = rampLevel(this.duckRamp, now);
    const param = this.bus.gain;
    param.cancelScheduledValues(now);
    if (rampMs <= 0) {
      param.setValueAtTime(MUSIC_VOLUME * level, now);
      this.duckRamp = { from: level, to: level, start: now, end: now };
      return;
    }
    const end = now + rampMs / 1000;
    param.setValueAtTime(MUSIC_VOLUME * from, now);
    param.linearRampToValueAtTime(MUSIC_VOLUME * level, end);
    this.duckRamp = { from, to: level, start: now, end };
  }

  /** Stops and goes back to the default suburban track. Call on game restart. */
  reset(): void {
    this.nextTrack = null;
    this.currentTrack = DEFAULT_TRACK;
    this.stop();
  }

  /** Stops everything, aborts every fetch and releases the nodes and every decoded buffer. */
  destroy(): void {
    this.destroyed = true;
    this.nextTrack = null;
    this.stop();
    this.prefetchController.abort();
    this.defaultBytes = null;
    this.bus?.disconnect();
    this.bus = null;
    this.buffers.clear();
  }

  // ── Track and buffer bookkeeping ──

  /** Changes the current track while nothing will be heard; it starts from the beginning. */
  private switchTrack(track: string): void {
    this.currentTrack = track;
    this.position = 0;
    // Whatever was announced as "next" is stale now; the next preload names the one after
    this.nextTrack = null;
    this.pruneLoads();
  }

  /** The default track stays decoded for restarts; otherwise only the current and the next. */
  private isWanted(track: string): boolean {
    return !this.destroyed && (track === DEFAULT_TRACK || track === this.currentTrack || track === this.nextTrack);
  }

  /** Releases decoded tracks nobody wants and aborts loads that are no longer needed. */
  private pruneLoads(): void {
    for (const track of [...this.buffers.keys()]) {
      if (!this.isWanted(track)) this.buffers.delete(track);
    }
    for (const [track, load] of [...this.loads]) {
      if (this.isWanted(track)) continue;
      load.controller.abort();
      this.loads.delete(track);
    }
  }

  /** Starts fetching the default track's bytes (no decode, no context). */
  private prefetchDefaultTrack(): void {
    const { signal } = this.prefetchController;
    this.defaultBytes = this.env.fetchBytes(DEFAULT_TRACK, signal).then(
      (bytes) => bytes,
      // Not an error yet: the first real load of this track fetches again and is the one
      // that warns if the network is still failing
      () => null,
    );
  }

  /** The encoded bytes of a track: the prefetched ones for the default track, else a fresh fetch. */
  private async bytesFor(track: string, signal: AbortSignal): Promise<ArrayBuffer> {
    if (track === DEFAULT_TRACK && this.defaultBytes) {
      const prefetched = this.defaultBytes;
      this.defaultBytes = null;
      const bytes = await prefetched;
      if (bytes) return bytes;
    }
    return this.env.fetchBytes(track, signal);
  }

  /**
   * Fetches and decodes a track once; concurrent callers share the request. Never rejects.
   * The context is passed in (taken synchronously by the caller) so no continuation here
   * can create one after the game was torn down. A load that stops being wanted is aborted
   * and never reaches the decoder.
   */
  private loadTrack(track: string, ctx: MusicContext): Promise<MusicBuffer | null> {
    const cached = this.buffers.get(track);
    if (cached) return Promise.resolve(cached);
    const pending = this.loads.get(track);
    if (pending) return pending.promise;

    const controller = new AbortController();
    const { signal } = controller;
    const run = async (): Promise<MusicBuffer | null> => {
      try {
        const bytes = await this.bytesFor(track, signal);
        if (signal.aborted || !this.isWanted(track)) return null;
        const buffer = await ctx.decodeAudioData(bytes);
        if (this.isWanted(track)) this.buffers.set(track, buffer);
        return buffer;
      } catch (error) {
        if (signal.aborted || this.destroyed) return null;
        console.warn(`[MusicPlayer] Could not load music track "${track}"; continuing without it.`, error);
        return null;
      } finally {
        if (this.loads.get(track)?.controller === controller) this.loads.delete(track);
      }
    };
    const promise = run();
    this.loads.set(track, { promise, controller });
    return promise;
  }

  // ── Playing ──

  /** The shared context, or null (with a warning) when it cannot be obtained. */
  private contextOrWarn(track: string): MusicContext | null {
    if (this.destroyed) return null;
    try {
      this.ctx = this.env.getContext();
      return this.ctx;
    } catch (error) {
      console.warn(`[MusicPlayer] Cannot play music track "${track}": no audio context; continuing without it.`, error);
      return null;
    }
  }

  /**
   * Resolves the context and the decoded track together. Failures (no context, context
   * that will not resume, fetch or decode errors) are warned about here and yield null:
   * the game carries on silently and the next start/unmute/resume tries again. Never rejects.
   */
  private async prepare(track: string): Promise<Ready | null> {
    const ctx = this.contextOrWarn(track);
    if (!ctx) return null;
    try {
      const [buffer, running] = await Promise.all([this.loadTrack(track, ctx), this.ensureRunning(ctx)]);
      return buffer && running ? { ctx, buffer } : null;
    } catch (error) {
      if (!this.destroyed) {
        console.warn(`[MusicPlayer] Cannot play music track "${track}"; continuing without it.`, error);
      }
      return null;
    }
  }

  /** Resumes a suspended or iOS-"interrupted" context and waits for it. False if it is closed. */
  private async ensureRunning(ctx: MusicContext): Promise<boolean> {
    if (ctx.state === "running") return true;
    if (ctx.state === "closed" || this.destroyed) return false;
    await ctx.resume();
    return true;
  }

  /** Prepares `track`, then runs `begin` unless something newer happened meanwhile. Never rejects. */
  private async playWhenReady(track: string, token: number, begin: (ready: Ready) => void): Promise<void> {
    const ready = await this.prepare(track);
    if (!ready || token !== this.epoch) return;
    try {
      begin(ready);
    } catch (error) {
      console.warn(`[MusicPlayer] Cannot play music track "${track}"; continuing without it.`, error);
    }
  }

  /** Starts `currentTrack` at `position` once it is decoded and the context is running. */
  private playCurrent(): void {
    if (this.active) return;
    const token = ++this.epoch;
    const offset = this.position;
    void this.playWhenReady(this.currentTrack, token, (ready) => {
      this.active = this.createVoice(ready.ctx, ready.buffer, offset, 1);
    });
  }

  /** Brings the incoming track of a crossfade in, always faded; late arrivals get a short fade-in. */
  private startIncoming(ready: Ready, deadline: number): void {
    const { ctx, buffer } = ready;
    if (this.active) this.retire(ctx, this.active, ctx.currentTime + SUPERSEDE_FADE_S);
    const voice = this.createVoice(ctx, buffer, 0, 0);
    this.fade(ctx, voice, 1, Math.max(deadline, ctx.currentTime + LATE_FADE_IN_S));
    this.active = voice;
  }

  /** Wires a looping source through its own gain into the bus and starts it. */
  private createVoice(ctx: MusicContext, buffer: MusicBuffer, offset: number, initialGain: number): Voice {
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    // Silent before the source starts, so a faded-in track cannot flash at full volume
    if (initialGain !== 1) gain.gain.setValueAtTime(initialGain, now);
    source.connect(gain);
    gain.connect(this.ensureBus(ctx));
    const start = buffer.duration > 0 ? offset % buffer.duration : 0;
    source.start(0, start);
    return {
      source,
      gain,
      startedAt: now,
      offset: start,
      duration: buffer.duration,
      ramp: { from: initialGain, to: initialGain, start: now, end: now },
      stopAt: 0,
    };
  }

  private ensureBus(ctx: MusicContext): MusicGainNode {
    if (this.bus) return this.bus;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(MUSIC_VOLUME * rampLevel(this.duckRamp, ctx.currentTime), ctx.currentTime);
    bus.connect(ctx.destination);
    this.bus = bus;
    return bus;
  }

  /** Where in its loop a voice is right now, in seconds. */
  private positionOf(voice: Voice): number {
    if (!this.ctx || voice.duration <= 0) return 0;
    return (voice.offset + (this.ctx.currentTime - voice.startedAt)) % voice.duration;
  }

  // ── Fades ──

  /** Ramps a voice from the level it is at right now to `target` by audio time `end`. */
  private fade(ctx: MusicContext, voice: Voice, target: number, end: number): void {
    const now = ctx.currentTime;
    const from = rampLevel(voice.ramp, now);
    const param = voice.gain.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    if (end > now) param.linearRampToValueAtTime(target, end);
    else param.setValueAtTime(target, now);
    voice.ramp = { from, to: target, start: now, end: Math.max(end, now) };
  }

  /** Fades a voice out by `end`, then stops it (see sweep). */
  private retire(ctx: MusicContext, voice: Voice, end: number): void {
    this.fade(ctx, voice, 0, end);
    voice.stopAt = end;
    this.retiring.push(voice);
    this.armSweep();
  }

  /** Arms the one timer that stops fully faded voices, for the earliest of them. */
  private armSweep(): void {
    this.cancelSweep?.();
    this.cancelSweep = null;
    const ctx = this.ctx;
    if (!ctx || this.retiring.length === 0) return;
    const earliest = Math.min(...this.retiring.map((voice) => voice.stopAt));
    const delayMs = Math.max(0, earliest - ctx.currentTime) * 1000;
    this.cancelSweep = this.env.setTimer(() => this.sweep(), delayMs);
  }

  /** Stops voices whose fade-out has finished, releasing their buffers. */
  private sweep(): void {
    this.cancelSweep = null;
    const now = this.ctx?.currentTime ?? 0;
    this.retiring = this.retiring.filter((voice) => {
      if (voice.stopAt > now + CLOCK_EPSILON_S) return true;
      this.stopVoice(voice);
      return false;
    });
    this.armSweep();
  }

  // ── Stopping ──

  /** Stops all sound, remembering where the current track was. Used by pause and mute. */
  private silence(): void {
    this.epoch++;
    if (this.active) this.position = this.positionOf(this.active);
    this.killVoices();
  }

  private stopVoice(voice: Voice): void {
    voice.source.stop();
    voice.source.disconnect();
    voice.gain.disconnect();
  }

  /** Stops every node at once and cancels the sweep timer. */
  private killVoices(): void {
    this.cancelSweep?.();
    this.cancelSweep = null;
    for (const voice of this.retiring) this.stopVoice(voice);
    this.retiring = [];
    if (this.active) this.stopVoice(this.active);
    this.active = null;
  }
}
