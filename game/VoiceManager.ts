/**
 * Plays Edy's voice lines. Owned by `SoundManager`, which lends it the shared AudioContext
 * (created on the first user gesture) and the SFX mute, and ducks the music while a line plays.
 *
 * Clips are optional: with none installed `say` simply does nothing, and lines light up as
 * files are added to `public/voice/` (see `voiceLines.ts` and `public/voice/README.md`).
 */
import {
  VOICE_DIR,
  VOICE_EVENTS,
  VOICE_MANIFEST_FILE,
  clipKeyOfFile,
  clipKeysFor,
  type VoiceEvent,
} from "./voiceLines";

/** What the voice needs from its owner, kept as an interface so it stays decoupled from SoundManager. */
export interface VoiceHost {
  /** The shared AudioContext, created and resumed on demand. */
  getContext(): AudioContext;
  /** True while sound effects are muted; voice follows the SFX mute. */
  isMuted(): boolean;
  /** Scales the music volume to `level` (1 = normal) over `rampMs`. */
  duckMusic(level: number, rampMs: number): void;
}

/** Optional detail for `VoiceManager.say`. */
export interface SayOptions {
  /** Picks a more specific clip set: a crash variant id, or a biome id. */
  variant?: string;
  /**
   * If a more important line is still playing, say this one right after it instead of dropping
   * it. For moments that matter more than their timing, like a new personal best at game over.
   */
  wait?: boolean;
}

/** Minimum time between two lines starting, unless the new one outranks the last. */
const GLOBAL_COOLDOWN_MS = 1800;
/**
 * Minimum time between two chatter lines (trick, grind, big-air reactions) starting, whatever
 * their priority, so a long combo gets a shout now and then instead of one per trick.
 */
const CHATTER_COOLDOWN_MS = 6000;
/** Music level while Edy speaks, how fast it drops, and how long it takes to come back. */
const DUCK_LEVEL = 0.5;
const DUCK_IN_MS = 80;
const DUCK_RELEASE_MS = 300;
/** Playback-rate spread around 1 (±5 %) so repeats sound less canned. */
const RATE_JITTER = 0.05;
/** How long a held-back line stays worth saying; any later and it no longer fits the moment. */
const HELD_LINE_TTL_MS = 2500;

interface Playing {
  source: AudioBufferSourceNode;
  priority: number;
}

/** A line that could not be said yet: clips were still loading, or it was asked to `wait`. */
interface HeldLine {
  event: VoiceEvent;
  variant?: string;
  heldAtMs: number;
}

/** Shape of public/voice/manifest.json. */
function isManifest(value: unknown): value is { files: string[] } {
  if (typeof value !== "object" || value === null || !("files" in value)) return false;
  const { files } = value;
  return Array.isArray(files) && files.every((f) => typeof f === "string");
}

export class VoiceManager {
  /** Decoded clips by clip-set key (`crash`, `crash-faceplant`, `biome-dubai`, ...). */
  private clips = new Map<string, AudioBuffer[]>();
  /** Index of the clip played last per key, so a line is never repeated back to back. */
  private lastIndex = new Map<string, number>();
  private preloadStarted = false;
  /** True while the manifest and clips are being fetched and decoded. */
  private loading = false;
  /** The latest line held back to be said later; only one, so stale chatter never piles up. */
  private held: HeldLine | null = null;
  private destroyed = false;
  private playing: Playing | null = null;
  private lastStartMs = -Infinity;
  private lastPriority = 0;
  private lastChatterStartMs = -Infinity;

  /**
   * @param host - Shared audio context, mute state and music ducking.
   * @param random - Randomness source; injectable so the rules can be tested deterministically.
   */
  constructor(
    private readonly host: VoiceHost,
    private readonly random: () => number = Math.random,
  ) {}

  /**
   * Starts loading every clip listed in the manifest. Call on the first user gesture (run start);
   * it returns immediately and runs only once. A line asked for while clips are still loading
   * (the run-start line, typically) is held and said once they are ready, if still fresh.
   * Missing or broken clips are reported in one `console.info` summary, never as per-file errors.
   */
  preload(): void {
    if (this.preloadStarted || this.destroyed) return;
    this.preloadStarted = true;
    this.loading = true;
    void this.loadClips().finally(() => {
      this.loading = false;
      this.sayHeld();
    });
  }

  private async loadClips(): Promise<void> {
    let files: string[];
    try {
      const response = await fetch(`${VOICE_DIR}/${VOICE_MANIFEST_FILE}`);
      // No manifest simply means no voice clips yet
      if (!response.ok) return;
      const manifest: unknown = await response.json();
      if (!isManifest(manifest)) {
        console.info("[voice] manifest.json has no valid \"files\" list; voice lines are off");
        return;
      }
      files = manifest.files;
    } catch {
      // Offline or an unreadable manifest: allow another attempt on the next run
      this.preloadStarted = false;
      return;
    }
    // Unmounted while the manifest loaded: getContext() would open a new AudioContext nobody closes
    if (files.length === 0 || this.destroyed) return;

    const ctx = this.host.getContext();
    const skipped: string[] = [];
    await Promise.all(
      files.map(async (file) => {
        const key = clipKeyOfFile(file);
        if (!key) {
          skipped.push(file);
          return;
        }
        try {
          const response = await fetch(`${VOICE_DIR}/${file}`);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
          if (this.destroyed) return;
          this.clips.set(key, [...(this.clips.get(key) ?? []), buffer]);
        } catch {
          skipped.push(file);
        }
      }),
    );
    if (this.destroyed) return;
    const loaded = files.length - skipped.length;
    const note = skipped.length > 0 ? ` (skipped: ${skipped.join(", ")})` : "";
    console.info(`[voice] loaded ${loaded}/${files.length} clips${note}`);
  }

  /**
   * Says a line for `event`, if the rules allow: SFX not muted, a clip is loaded, nothing is
   * playing (only an `interrupts` event, the crash, may cut off a lower-priority line), the global
   * cooldown has passed (or this line outranks the last one), the chatter cooldown has passed for
   * trick reactions, and the event's chance roll succeeds. A non-chatter line that outranks the one
   * playing is held and said right after it. Never repeats the previous clip of the same set.
   * @param event - What happened.
   * @param options - Optional variant (crash type or biome) for a more specific line.
   * @returns True when a line started playing.
   * @example
   * voice.say("crash", { variant: "faceplant" });
   */
  say(event: VoiceEvent, options: SayOptions = {}): boolean {
    return this.trySay(event, options.variant, options.wait ?? false, false);
  }

  /**
   * The rules behind `say`. A held line, said later, skips the cooldown: the line that held it
   * back is what started the cooldown.
   */
  private trySay(event: VoiceEvent, variant: string | undefined, wait: boolean, ignoreCooldown: boolean): boolean {
    if (this.destroyed || this.host.isMuted()) return false;
    const key = clipKeysFor({ event, variant }).find((k) => (this.clips.get(k)?.length ?? 0) > 0);
    if (!key) {
      // The clip may simply not be decoded yet; say it when loading finishes
      if (this.loading && VOICE_EVENTS[event].holdable !== false) this.hold(event, variant);
      return false;
    }
    const buffers = this.clips.get(key);
    if (!buffers) return false;

    const { chance, priority, interrupts = false, chatter = false, holdable = true } = VOICE_EVENTS[event];
    const now = performance.now();
    if (chatter && now - this.lastChatterStartMs < CHATTER_COOLDOWN_MS) return false;
    if (this.playing) {
      const outranks = priority > this.playing.priority;
      if (!(interrupts && outranks)) {
        // Let Edy finish; a line that matters more than chatter goes on right after him
        if (holdable && (wait || (outranks && !chatter))) this.hold(event, variant);
        return false;
      }
    } else if (!ignoreCooldown && now - this.lastStartMs < GLOBAL_COOLDOWN_MS && priority <= this.lastPriority) {
      return false;
    }
    // Roll last, so a failed roll costs neither the cooldown nor a repeat-guard slot
    if (this.random() >= chance) return false;

    let index = Math.floor(this.random() * buffers.length);
    const previous = this.lastIndex.get(key);
    if (buffers.length > 1 && index === previous) index = (index + 1) % buffers.length;
    this.lastIndex.set(key, index);

    // The interrupted line hands over to this one without letting the music swell in between
    this.stopSource(false);
    this.play(buffers[index], priority);
    this.lastStartMs = now;
    this.lastPriority = priority;
    if (chatter) this.lastChatterStartMs = now;
    return true;
  }

  private hold(event: VoiceEvent, variant: string | undefined): void {
    this.held = { event, variant, heldAtMs: performance.now() };
  }

  /**
   * Says the held line if it is still fresh.
   * @returns True when it started playing.
   */
  private sayHeld(): boolean {
    const held = this.held;
    this.held = null;
    if (!held || performance.now() - held.heldAtMs > HELD_LINE_TTL_MS) return false;
    return this.trySay(held.event, held.variant, false, true);
  }

  private play(buffer: AudioBuffer, priority: number): void {
    const ctx = this.host.getContext();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1 + (this.random() * 2 - 1) * RATE_JITTER;
    source.connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
      if (this.playing?.source !== source) return;
      this.playing = null;
      // A line waiting for this one goes straight on, with the music still ducked
      if (this.sayHeld()) return;
      this.host.duckMusic(1, DUCK_RELEASE_MS);
    };
    this.playing = { source, priority };
    this.host.duckMusic(DUCK_LEVEL, DUCK_IN_MS);
    source.start();
  }

  /**
   * Cuts off the line that is playing, if any, and brings the music back. Used on pause,
   * restart and SFX mute so Edy never keeps talking over a frozen or fresh game.
   */
  stop(): void {
    this.held = null;
    this.stopSource(true);
  }

  private stopSource(releaseDuck: boolean): void {
    const current = this.playing;
    if (!current) return;
    this.playing = null;
    current.source.onended = null;
    current.source.stop();
    current.source.disconnect();
    if (releaseDuck) this.host.duckMusic(1, DUCK_RELEASE_MS);
  }

  /** Stops playback for good and drops the decoded clips; a late preload result is discarded. */
  destroy(): void {
    this.destroyed = true;
    this.held = null;
    this.stopSource(false);
    this.clips.clear();
  }
}
