import { describe, expect, it } from "vitest";
import { DUST_BURST_MAX, DUST_BURST_MIN, DUST_LIFE_MAX, DUST_POOL_SIZE, DustPuffs, dustStrengthForFall } from "./DustPuffs";

/** Cycles through fixed values so runs are repeatable. */
function seeded(): () => number {
  const values = [0.1, 0.5, 0.9, 0.3, 0.7];
  let i = 0;
  return () => values[i++ % values.length];
}

const live = (d: DustPuffs) => d.puffs.filter((p) => p.active);

describe("DustPuffs", () => {
  it("spawns a burst sized by strength", () => {
    const d = new DustPuffs(seeded());
    d.spawn(100, 400, 0);
    expect(live(d)).toHaveLength(DUST_BURST_MIN);
    d.clear();
    d.spawn(100, 400, 1);
    expect(live(d)).toHaveLength(DUST_BURST_MAX);
  });

  it("is deterministic for the same rng", () => {
    const a = new DustPuffs(seeded());
    const b = new DustPuffs(seeded());
    a.spawn(10, 20, 0.5);
    b.spawn(10, 20, 0.5);
    a.update(2, 5);
    b.update(2, 5);
    expect(a.puffs).toEqual(b.puffs);
  });

  it("scrolls puffs left with the world and lifts them", () => {
    const d = new DustPuffs(seeded());
    d.spawn(100, 400, 0.5);
    const before = live(d).map((p) => ({ x: p.x, y: p.y }));
    d.update(1, 6);
    live(d).forEach((p, i) => {
      expect(p.x).toBeLessThan(before[i].x - 6);
      expect(p.y).toBeLessThan(before[i].y);
    });
  });

  it("does not move puffs when dt is 0", () => {
    const d = new DustPuffs(seeded());
    d.spawn(100, 400, 0.5);
    const snap = JSON.stringify(d.puffs);
    d.update(0, 6);
    expect(JSON.stringify(d.puffs)).toBe(snap);
  });

  it("frees puffs once their life is over", () => {
    const d = new DustPuffs(seeded());
    d.spawn(0, 0, 1);
    d.update(DUST_LIFE_MAX + 1, 0);
    expect(live(d)).toHaveLength(0);
  });

  it("never grows past the pool and drops overflow", () => {
    const d = new DustPuffs(seeded());
    for (let i = 0; i < 20; i++) d.spawn(0, 0, 1);
    expect(d.puffs).toHaveLength(DUST_POOL_SIZE);
    expect(live(d)).toHaveLength(DUST_POOL_SIZE);
  });

  it("clear frees everything", () => {
    const d = new DustPuffs(seeded());
    d.spawn(0, 0, 1);
    d.clear();
    expect(live(d)).toHaveLength(0);
  });

  it("fades in then out and stays within the peak alpha", () => {
    const d = new DustPuffs(seeded());
    d.spawn(0, 0, 1);
    const p = live(d)[0];
    expect(DustPuffs.alphaOf(p)).toBe(0);
    p.age = p.life * 0.15;
    const mid = DustPuffs.alphaOf(p);
    p.age = p.life * 0.9;
    expect(DustPuffs.alphaOf(p)).toBeLessThan(mid);
    expect(mid).toBeLessThanOrEqual(p.alpha);
  });
});

describe("frame-rate independence", () => {
  it("12 steps of dt 1 match 24 steps of dt 0.5, and both expire together", () => {
    const a = new DustPuffs(seeded());
    const b = new DustPuffs(seeded());
    a.spawn(100, 400, 0.7);
    b.spawn(100, 400, 0.7);
    for (let i = 0; i < 12; i++) a.update(1, 5);
    for (let i = 0; i < 24; i++) b.update(0.5, 5);
    a.puffs.forEach((p, i) => {
      expect(p.active).toBe(b.puffs[i].active);
      expect(p.x).toBeCloseTo(b.puffs[i].x, 0);
      expect(p.y).toBeCloseTo(b.puffs[i].y, 0);
    });
    for (let i = 0; i < 20; i++) a.update(1, 5);
    for (let i = 0; i < 40; i++) b.update(0.5, 5);
    expect(live(a)).toHaveLength(0);
    expect(live(b)).toHaveLength(0);
  });
});

describe("dustStrengthForFall", () => {
  it("clamps between the minimum and 1", () => {
    expect(dustStrengthForFall(0)).toBe(0.3);
    expect(dustStrengthForFall(100)).toBe(1);
    expect(dustStrengthForFall(7)).toBeCloseTo(0.5);
  });
});
