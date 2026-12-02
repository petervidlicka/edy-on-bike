/**
 * Ground dust puffs: a small fixed pool of soft, short-lived clouds kicked up when the rider
 * leaves or touches a surface. Pure simulation (no canvas), so it is unit-testable and keeps
 * the engine's hot path free of allocation: every puff object is created once up front and
 * reused. Cosmetic only, so the default rng is Math.random and must never be the seeded
 * multiplayer rng. Drawing lives in rendering/DustRenderer.ts.
 */

/** Pool size; a burst that finds no free slot simply drops its extra puffs. */
export const DUST_POOL_SIZE = 28;
/** Puffs per burst: a weak burst gets the minimum, a full-strength one the maximum. */
export const DUST_BURST_MIN = 3;
/** Puffs in a full-strength burst. */
export const DUST_BURST_MAX = 5;
/** Lifetime range in 60fps frame units (18 to 30 frames is 0.3 to 0.5 s). */
export const DUST_LIFE_MIN = 18;
/** Longest puff lifetime in frames (0.5 s at 60 fps). */
export const DUST_LIFE_MAX = 30;
/** Per-frame velocity retention, so puffs slow into a lazy drift. */
const DUST_DRAG = 0.94;
/** Rearward speed range (world units per frame, relative to the ground). */
const DUST_BACK_MIN = 0.4;
const DUST_BACK_MAX = 1.5;
/** Upward speed range (world units per frame). */
const DUST_UP_MIN = 0.25;
const DUST_UP_MAX = 0.8;
/** Start radius range in world units, and how much a puff swells by the end of its life. */
const DUST_RADIUS_MIN = 4;
const DUST_RADIUS_MAX = 7;
const DUST_GROWTH = 0.9;
/** Peak opacity of a full-strength puff; weaker bursts scale down from it. */
const DUST_PEAK_ALPHA = 0.34;
/** Fall speed (world units per frame) that counts as a full-strength landing. */
const DUST_FULL_FALL_SPEED = 14;
const DUST_MIN_STRENGTH = 0.3;

/** One pooled puff. `active` is false for free slots; everything else is only meaningful while active. */
export interface DustPuff {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Frames lived so far. */
  age: number;
  /** Total lifetime in frames. */
  life: number;
  /** Radius at birth, in world units. */
  radius: number;
  /** Opacity at the strongest point of its life. */
  alpha: number;
}

/** Source of numbers in [0, 1); injected so tests can be deterministic. */
export type DustRandom = () => number;

/**
 * Turns a landing's downward speed into a burst strength, so a hard landing kicks up more
 * dust than a soft one.
 * @param fallSpeed - Downward speed at impact in world units per frame (positive is down).
 * @returns Strength in [0.3, 1].
 */
export function dustStrengthForFall(fallSpeed: number): number {
  return Math.min(1, Math.max(DUST_MIN_STRENGTH, fallSpeed / DUST_FULL_FALL_SPEED));
}

/**
 * Fixed-size pool of dust puffs. Create once per engine; `clear` on a new run.
 *
 * @example
 * const dust = new DustPuffs();
 * dust.spawn(rider.x, groundY, 0.5);
 * dust.update(dt, speed); // puffs scroll left with the world
 */
export class DustPuffs {
  /** The whole pool; the renderer walks it and draws the `active` ones. Never resized. */
  readonly puffs: readonly DustPuff[];
  private readonly random: DustRandom;

  /** @param random - Optional rng for deterministic tests; defaults to Math.random. */
  constructor(random: DustRandom = Math.random) {
    this.random = random;
    const pool: DustPuff[] = [];
    for (let i = 0; i < DUST_POOL_SIZE; i++) {
      pool.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, radius: 0, alpha: 0 });
    }
    this.puffs = pool;
  }

  /**
   * Kicks up a burst of puffs at a point on the ground.
   * @param x - World x of the contact point.
   * @param y - World y of the surface the dust sits on.
   * @param strength - 0..1; more puffs, a little more opaque.
   */
  spawn(x: number, y: number, strength: number): void {
    const s = Math.min(1, Math.max(0, strength));
    const count = DUST_BURST_MIN + Math.round((DUST_BURST_MAX - DUST_BURST_MIN) * s);
    const rnd = this.random;
    for (let n = 0; n < count; n++) {
      const puff = this.findFree();
      if (!puff) return;
      puff.active = true;
      puff.x = x + (rnd() - 0.5) * 12;
      puff.y = y - rnd() * 3;
      puff.vx = -(DUST_BACK_MIN + rnd() * (DUST_BACK_MAX - DUST_BACK_MIN));
      puff.vy = -(DUST_UP_MIN + rnd() * (DUST_UP_MAX - DUST_UP_MIN));
      puff.age = 0;
      puff.life = DUST_LIFE_MIN + rnd() * (DUST_LIFE_MAX - DUST_LIFE_MIN);
      puff.radius = DUST_RADIUS_MIN + rnd() * (DUST_RADIUS_MAX - DUST_RADIUS_MIN);
      puff.alpha = DUST_PEAK_ALPHA * (0.6 + 0.4 * s);
    }
  }

  /**
   * Advances every live puff. Puffs belong to the ground, so they slide left by the world's
   * scroll while they drift and fade.
   * @param dt - Frame units (1 = one 60fps frame).
   * @param scroll - World scroll speed in units per frame; pass 0 while the world is not moving.
   */
  update(dt: number, scroll: number): void {
    const drag = Math.pow(DUST_DRAG, dt);
    for (const p of this.puffs) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      p.x += (p.vx - scroll) * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
    }
  }

  /** Frees every puff, e.g. when a new run starts. */
  clear(): void {
    for (const p of this.puffs) p.active = false;
  }

  /** Radius of a puff right now; it swells as it thins out. */
  static radiusOf(p: DustPuff): number {
    return p.radius * (1 + DUST_GROWTH * (p.age / p.life));
  }

  /** Opacity of a puff right now: a fast fade-in over the first sliver of life, then a fade-out. */
  static alphaOf(p: DustPuff): number {
    const t = p.age / p.life;
    const fadeIn = Math.min(1, t / 0.15);
    return p.alpha * fadeIn * (1 - t);
  }

  private findFree(): DustPuff | null {
    for (const p of this.puffs) if (!p.active) return p;
    return null;
  }
}
