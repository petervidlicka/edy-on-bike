/**
 * Background music through Web Audio, so volume works on iOS (where HTMLAudioElement.volume
 * is read-only): crossfades between biome tracks, ducking under voice lines, mute and
 * pause/resume. Owned by SoundManager, which exposes it through its own music methods.
 *
 * Graph: AudioBufferSourceNode (looping) -> per-track GainNode (crossfade) -> one music bus
 * GainNode (base volume x duck level) -> destination. All fades are scheduled on the audio
 * clock; the only timers are the ones that tidy up after a crossfade.
 *
 * Decoded tracks are large (tens of MB), so only the playing track and, at most, the next
 * one are kept; see {@link MusicPlayer.preload}.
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

/** A playing track: its source, its crossfade gain, and where in the track it started. */
interface Voice {
  readonly source: MusicSourceNode;
  readonly gain: MusicGainNode;
  /** AudioContext time at which the source was started. */
  readonly startedAt: number;
  /** Offset into the track, in seconds, at which it was started. */
  readonly offset: number;
  readonly duration: number;
}

/** Duck gain ramp, kept so the level at any instant is known without reading AudioParam.value. */
interface DuckRamp {
  from: number;
  to: number;
  start: number;
  end: number;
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
  /** The track being faded out, during a crossfade. */
  private outgoing: Voice | null = null;
  /** Set while a crossfade is running; cancels its tidy-up timer. */
  private fade: { cancelTimer: () => void } | null = null;

  private duckRamp: DuckRamp = { from: 1, to: 1, start: 0, end: 0 };
  private readonly buffers = new Map<string, MusicBuffer>();
  private readonly loads = new Map<string, Promise<MusicBuffer | null>>();

  /**
   * @param env - Audio context, loader and timers; injected so tests can fake Web Audio.
   */
  constructor(private readonly env: MusicAudioEnv) {}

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

  /** Stops the music and rewinds; keeps only the current track's decoded buffer. */
  stop(): void {
    this.playing = false;
    this.paused = false;
    this.epoch++;
    this.killVoices();
    this.position = 0;
    this.nextTrack = null;
    this.pruneBuffers();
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
   * audible, the old track fades out over `durationMs` and the new one fades in; if the new
   * track has not finished decoding, the old one still fades out on time and the new one
   * fades in as soon as it is ready. A crossfade already running is completed first.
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
    this.completeCrossfade();
    const outgoing = this.active;
    this.switchTrack(track);
    if (!outgoing || !this.ctx) {
      // Nothing is sounding yet (first track still decoding): just start the new one
      this.playCurrent();
      return;
    }
    const token = ++this.epoch;
    const now = this.ctx.currentTime;
    const deadline = now + Math.max(durationMs, 0) / 1000;
    this.active = null;
    this.outgoing = outgoing;
    outgoing.gain.gain.cancelScheduledValues(now);
    outgoing.gain.gain.setValueAtTime(1, now);
    outgoing.gain.gain.linearRampToValueAtTime(0, deadline);
    this.scheduleFinish(deadline);
    void this.prepare(track).then((ready) => {
      if (ready && token === this.epoch) this.startIncoming(ready, deadline);
    });
  }

  /**
   * Starts fetching and decoding a track that will be needed soon, so the crossfade into it
   * does not wait for the decode. Does nothing while stopped or muted. Only this track and
   * the current one are ever kept.
   * @param track - Public path of the upcoming track.
   */
  preload(track: string): void {
    if (this.destroyed || !this.playing || this.muted || track === this.currentTrack) return;
    this.nextTrack = track;
    void this.loadTrack(track);
  }

  /**
   * Eases the music to `level` times normal volume on the bus, so it composes with a
   * crossfade and survives track changes.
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
    const from = this.duckLevelAt(now);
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
    this.stop();
    this.currentTrack = DEFAULT_TRACK;
    this.pruneBuffers();
  }

  /** Stops everything and releases the nodes and every decoded buffer. */
  destroy(): void {
    this.stop();
    this.destroyed = true;
    this.bus?.disconnect();
    this.bus = null;
    this.buffers.clear();
    this.loads.clear();
  }

  // ── Internals ──

  /** Changes the current track while nothing will be heard; it starts from the beginning. */
  private switchTrack(track: string): void {
    this.currentTrack = track;
    this.position = 0;
    // Whatever was announced as "next" is stale now; the next preload names the one after
    this.nextTrack = null;
    this.pruneBuffers();
  }

  /** Stops all sound, remembering where the current track was. Used by pause and mute. */
  private silence(): void {
    this.epoch++;
    this.completeCrossfade();
    if (this.active) this.position = this.positionOf(this.active);
    this.killVoices();
  }

  /** Where in its loop a voice is right now, in seconds. */
  private positionOf(voice: Voice): number {
    if (!this.ctx || voice.duration <= 0) return 0;
    return (voice.offset + (this.ctx.currentTime - voice.startedAt)) % voice.duration;
  }

  /** Starts `currentTrack` at `position` once it is decoded and the context is running. */
  private playCurrent(): void {
    if (this.active) return;
    const token = ++this.epoch;
    const offset = this.position;
    void this.prepare(this.currentTrack).then((ready) => {
      if (!ready || token !== this.epoch) return;
      this.active = this.createVoice(ready.ctx, ready.buffer, offset);
    });
  }

  /** Brings the incoming track of a crossfade in; late arrivals still get a short fade-in. */
  private startIncoming(ready: Ready, deadline: number): void {
    const { ctx, buffer } = ready;
    const now = ctx.currentTime;
    const voice = this.createVoice(ctx, buffer, 0);
    const fadeEnd = Math.max(deadline, now + LATE_FADE_IN_S);
    voice.gain.gain.setValueAtTime(0, now);
    voice.gain.gain.linearRampToValueAtTime(1, fadeEnd);
    this.active = voice;
    if (this.fade && fadeEnd > deadline) this.scheduleFinish(fadeEnd);
  }

  /** Wires a looping source through its own gain into the bus and starts it. */
  private createVoice(ctx: MusicContext, buffer: MusicBuffer, offset: number): Voice {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    source.connect(gain);
    gain.connect(this.ensureBus(ctx));
    const start = buffer.duration > 0 ? offset % buffer.duration : 0;
    source.start(0, start);
    return { source, gain, startedAt: ctx.currentTime, offset: start, duration: buffer.duration };
  }

  private ensureBus(ctx: MusicContext): MusicGainNode {
    if (this.bus) return this.bus;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(MUSIC_VOLUME * this.duckLevelAt(ctx.currentTime), ctx.currentTime);
    bus.connect(ctx.destination);
    this.bus = bus;
    return bus;
  }

  private duckLevelAt(time: number): number {
    const { from, to, start, end } = this.duckRamp;
    if (time >= end) return to;
    return from + ((to - from) * (time - start)) / (end - start);
  }

  /** Arms the timer that ends the crossfade at audio time `at`, replacing any earlier one. */
  private scheduleFinish(at: number): void {
    this.fade?.cancelTimer();
    const ctx = this.ctx;
    if (!ctx) return;
    const delayMs = Math.max(0, at - ctx.currentTime) * 1000;
    this.fade = { cancelTimer: this.env.setTimer(() => this.completeCrossfade(), delayMs) };
  }

  /** Jumps a crossfade to its end: the outgoing track stops, the new one is at full gain. */
  private completeCrossfade(): void {
    if (!this.fade && !this.outgoing) return;
    this.fade?.cancelTimer();
    this.fade = null;
    if (this.outgoing) this.stopVoice(this.outgoing);
    this.outgoing = null;
    if (this.active && this.ctx) {
      const now = this.ctx.currentTime;
      this.active.gain.gain.cancelScheduledValues(now);
      this.active.gain.gain.setValueAtTime(1, now);
    }
    this.pruneBuffers();
  }

  private stopVoice(voice: Voice): void {
    voice.source.stop();
    voice.source.disconnect();
    voice.gain.disconnect();
  }

  /** Stops every node and cancels the crossfade timer. */
  private killVoices(): void {
    this.fade?.cancelTimer();
    this.fade = null;
    for (const voice of [this.outgoing, this.active]) {
      if (voice) this.stopVoice(voice);
    }
    this.outgoing = null;
    this.active = null;
  }

  /**
   * Resolves the context and the decoded track together. Failures (no context, context
   * that will not resume, fetch or decode errors) are warned about here and yield null:
   * the game carries on silently and the next start/unmute/resume tries again.
   */
  private async prepare(track: string): Promise<Ready | null> {
    if (this.destroyed) return null;
    try {
      const ctx = this.env.getContext();
      this.ctx = ctx;
      const [buffer] = await Promise.all([this.loadTrack(track), this.ensureRunning(ctx)]);
      return buffer ? { ctx, buffer } : null;
    } catch (error) {
      console.warn(`[MusicPlayer] Cannot play music track "${track}"; continuing without it.`, error);
      return null;
    }
  }

  /** Resumes a suspended or iOS-"interrupted" context and waits for it. */
  private async ensureRunning(ctx: MusicContext): Promise<void> {
    if (ctx.state !== "running") await ctx.resume();
  }

  /** Fetches and decodes a track once; concurrent callers share the request. Never rejects. */
  private loadTrack(track: string): Promise<MusicBuffer | null> {
    const cached = this.buffers.get(track);
    if (cached) return Promise.resolve(cached);
    const pending = this.loads.get(track);
    if (pending) return pending;
    const load = this.env.load(track).then(
      (buffer) => {
        this.loads.delete(track);
        // Drop it if the track stopped being wanted while it decoded
        if (this.isWanted(track)) this.buffers.set(track, buffer);
        return buffer;
      },
      (error: unknown) => {
        this.loads.delete(track);
        console.warn(`[MusicPlayer] Could not load music track "${track}"; continuing without it.`, error);
        return null;
      },
    );
    this.loads.set(track, load);
    return load;
  }

  private isWanted(track: string): boolean {
    return !this.destroyed && (track === this.currentTrack || track === this.nextTrack);
  }

  /** Releases decoded tracks that are neither playing nor next. */
  private pruneBuffers(): void {
    for (const track of [...this.buffers.keys()]) {
      if (!this.isWanted(track)) this.buffers.delete(track);
    }
  }
}

/** A context that is running together with the decoded track to play on it. */
interface Ready {
  ctx: MusicContext;
  buffer: MusicBuffer;
}
