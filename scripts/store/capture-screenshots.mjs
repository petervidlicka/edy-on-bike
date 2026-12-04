/**
 * Captures the App Store and Google Play screenshots from the running dev build.
 *
 * Each scene loads the game in headless Chrome at a store size, finds the live Engine through
 * React's fiber tree, stages one moment (debug obstacle course, biome skip, a small autopilot,
 * crash immunity where the shot needs it) and screenshots it with the dev-only and web-only
 * chrome hidden. Dev-only tooling: nothing here ships in the app.
 *
 * Needs, running: `npm run dev` (port 3000) and, for the multiplayer shot,
 * `cd party && npx wrangler dev` (port 8787).
 *
 * Usage: npm run store:screenshots [-- iphone ipad play] [-- --scenes=01-tricks,08-crash]
 * Writes docs/store/screenshots/<set>/<scene>.jpg. Set CHROME_PATH to use another Chrome.
 */
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = join(ROOT, "docs/store/screenshots");
const BASE = process.env.BASE ?? "http://localhost:3000";

/** Store screenshot sets: browser viewport × device pixel ratio = required pixel size. */
const PRESETS = {
  iphone: { dir: "ios-iphone-6.9", context: { viewport: { width: 956, height: 440 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } }, // 2868×1320
  ipad: { dir: "ios-ipad-13", context: { viewport: { width: 1376, height: 1032 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } }, // 2752×2064
  play: { dir: "play-phone", context: { viewport: { width: 960, height: 540 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } }, // 1920×1080
};

const args = process.argv.slice(2);
const sceneArg = args.find((a) => a.startsWith("--scenes="));
const requested = args.filter((a) => !a.startsWith("--"));
const presets = requested.length > 0 ? requested : Object.keys(PRESETS);
const only = sceneArg ? sceneArg.slice("--scenes=".length).split(",") : null;

/** Injected into every page: engine lookup, god mode, a tiny autopilot, and UI cleanup. */
function pageHelpers() {
  const H = {
    engine() {
      const c = document.querySelector("canvas");
      if (!c) return null;
      const key = Object.keys(c).find((k) => k.startsWith("__reactFiber$"));
      for (let f = c[key]; f; f = f.return) {
        for (let s = f.memoizedState; s && typeof s === "object" && "next" in s; s = s.next) {
          const v = s.memoizedState;
          if (v && v.current && typeof v.current.forceNextBiome === "function") return v.current;
        }
      }
      return null;
    },
    god(on) {
      const e = H.engine();
      if (!e.__origCrash) e.__origCrash = e.startCrash;
      e.startCrash = on ? function () {} : e.__origCrash;
    },
    /** Autopilot: jumps at ramps and rideables, clears everything else, does tricks off ramps. */
    pilot(opts) {
      H.pilotOpts = opts;
      if (H.pilotOn) return;
      H.pilotOn = true;
      const tick = () => {
        if (!H.pilotOn) return;
        const e = H.engine();
        const o = H.pilotOpts;
        if (e && e.state === "RUNNING") {
          const p = e.player;
          const front = p.x + p.width;
          for (const ob of e.obstacles) {
            const gap = ob.x - front;
            if (ob.__seen) continue;
            if (ob.ramp && o.rampJump === false) { ob.__seen = true; continue; }
            if (ob.ramp && gap < (o.rampLead ?? 10) && gap > -ob.width) {
              ob.__seen = true;
              setTimeout(() => e.jump(), o.rampJumpDelay ?? 60);
              setTimeout(() => o.flip === "front" ? e.frontflip() : o.flip === "back" ? e.backflip() : null, o.flipDelay ?? 160);
              setTimeout(() => o.pose === "superman" ? e.superman() : o.pose === "noHander" ? e.noHander() : null, o.poseDelay ?? 220);
            } else if (!ob.ramp && ob.rideable && gap < (o.rideLead ?? 70) && gap > 0) {
              ob.__seen = true;
              e.jump();
              setTimeout(() => e.jump(), o.rideDouble ?? 170);
            } else if (!ob.ramp && !ob.rideable && gap < (o.clearLead ?? 90) && gap > 0 && o.clear !== false) {
              ob.__seen = true;
              e.jump();
              setTimeout(() => e.jump(), 200);
            }
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    /** Hides dev-only and web-only chrome that the native app never shows. */
    clean() {
      for (const b of document.querySelectorAll("button")) {
        const t = b.textContent ?? "";
        if (t.startsWith("Debug:") || t === "Next Biome") b.style.visibility = "hidden";
      }
      for (const el of document.querySelectorAll("nextjs-portal")) el.style.display = "none";
      for (const el of document.querySelectorAll("button, div")) {
        if ((el.textContent ?? "").trim() === "Tap for fullscreen") el.style.visibility = "hidden";
      }
    },
  };
  window.__shot = H;
}

async function newPage(browser, preset, storage) {
  const ctx = await browser.newContext(PRESETS[preset].context);
  await ctx.addInitScript(pageHelpers);
  await ctx.addInitScript((s) => {
    const base = {
      "edy-player-name": "Edy",
      "edy-music-muted": "true",
      "edy-sfx-muted": "true",
      "edy-hint-ramp-seen": "1",
      "edy-hint-rideable-seen": "1",
      "edy-hint-trick-seen": "1",
      "edy-skin-state": JSON.stringify({ selectedSkinId: "default", bestScore: 900, cheatUnlocked: false }),
    };
    for (const [k, v] of Object.entries({ ...base, ...s })) localStorage.setItem(k, v);
  }, storage ?? {});
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  return { ctx, page };
}

async function startRun(page, { biomes = 0, course, gap = 900, god = true } = {}) {
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__shot.engine() !== null);
  await page.getByRole("button", { name: /start ride/i }).click();
  await page.waitForFunction(() => window.__shot.engine().state === "RUNNING");
  await page.evaluate(({ biomes, course, gap, god }) => {
    const e = window.__shot.engine();
    window.__shot.god(god);
    for (let i = 0; i < biomes; i++) e.forceNextBiome();
    if (course) e.setDebugObstacles(course, gap);
  }, { biomes, course, gap, god });
}

/** Waits for `cond` (evaluated in the page every frame) to hold, then hides the chrome and screenshots. */
async function snapWhen(page, file, cond, arg, timeout = 45000) {
  await page.waitForFunction(cond, arg, { timeout, polling: "raf" });
  await page.evaluate(() => window.__shot.clean());
  await page.screenshot({ path: file });
}

const airborneHigh = ({ minFlip }) => {
  const e = window.__shot.engine();
  const p = e.player;
  const flipping = Math.abs(p.backflipAngle) > (minFlip ?? 1.2) && Math.abs(p.backflipAngle) < 5.2;
  return e.state === "RUNNING" && !p.isOnGround && !p.ridingObstacle && flipping && p.activeTrick !== "NONE";
};

const SCENES = {
  "01-tricks": async (page, file) => {
    await startRun(page, { course: ["CURVED_RAMP", "STRAIGHT_RAMP"], gap: 1100 });
    await page.evaluate(() => window.__shot.pilot({ flip: "back", pose: "superman", rampLead: 0, rampJumpDelay: 0, flipDelay: 60, poseDelay: 90 }));
    await page.waitForTimeout(12000); // a few ramps first so the combo counter is up
    await snapWhen(page, file, () => {
      const e = window.__shot.engine();
      const p = e.player;
      const h = e.groundY - (p.y + p.height);
      return e.state === "RUNNING" && p.activeTrick !== "NONE" && Math.abs(p.backflipAngle) > 1.4 && Math.abs(p.backflipAngle) < 4.5 && h > 50 && h < 150;
    });
  },
  "02-grind": async (page, file) => {
    await startRun(page, { course: ["CONTAINER_WITH_RAMP", "SMALL_TREE"], gap: 1000 });
    await page.evaluate(() => window.__shot.pilot({ rideLead: 150, rideDouble: 9999, clearLead: 80 }));
    await page.waitForTimeout(4000);
    await snapWhen(page, file, () => {
      const e = window.__shot.engine();
      const p = e.player;
      const ob = p.ridingObstacle;
      if (!ob) { window.__rideFrames = 0; return false; }
      window.__rideFrames = (window.__rideFrames ?? 0) + 1;
      return window.__rideFrames >= 10;
    });
  },
  "03-dubai": async (page, file) => {
    await startRun(page, { biomes: 1, course: ["LAMBORGHINI_HURACAN", "CURVED_RAMP", "CAMEL", "PINK_G_CLASS"], gap: 800 });
    await page.evaluate(() => window.__shot.pilot({ flip: "front", pose: "noHander", clearLead: 70 }));
    await page.waitForTimeout(7000);
    await snapWhen(page, file, () => {
      const e = window.__shot.engine();
      const p = e.player;
      return !p.isOnGround && p.velocityY < 0 && e.obstacles.some((o) => !o.ramp && o.x > p.x + 60 && o.x < p.x + 420);
    });
  },
  "04-austria": async (page, file) => {
    await startRun(page, { biomes: 2, course: ["SNOW_KICKER", "SNOWMAN", "RACE_SKIER", "SNOW_CAT"], gap: 800 });
    await page.evaluate(() => window.__shot.pilot({ flip: "back", pose: "noHander", clearLead: 70 }));
    await page.waitForTimeout(7000);
    await snapWhen(page, file, airborneHigh, { minFlip: 1.5 });
  },
  "05-tokyo": async (page, file) => {
    await startRun(page, { biomes: 3, course: ["JAPAN_TAXI", "CURVED_RAMP", "SUSHI_ROLLS", "UMBRELLA_CYCLIST"], gap: 800 });
    await page.evaluate(() => window.__shot.pilot({ flip: "front", pose: "superman", clearLead: 70 }));
    await page.waitForTimeout(8000);
    await snapWhen(page, file, () => {
      const e = window.__shot.engine();
      const p = e.player;
      return !p.isOnGround && !p.ridingObstacle && e.obstacles.some((o) => !o.ramp && o.x > p.x + 80 && o.x < p.x + 450);
    });
  },
  "06-multiplayer": async (page, file, preset, browser) => {
    // Second rider in its own browser context, joined by room code.
    const guest = await newPage(browser, preset, {
      "edy-player-name": "Mia",
      "edy-skin-state": JSON.stringify({ selectedSkinId: "neon", bestScore: 900, cheatUnlocked: true }),
    });
    try {
      await page.goto(`${BASE}/multiplayer`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: /create room/i }).click();
      await page.getByRole("button", { name: /i'm ready/i }).waitFor();
      const code = (await page.evaluate(() => document.body.innerText)).match(/ROOM CODE\s+([A-Z0-9]{4})/)[1];
      const g = guest.page;
      await g.goto(`${BASE}/multiplayer`, { waitUntil: "networkidle" });
      await g.getByPlaceholder("ABCD").fill(code);
      await g.getByRole("button", { name: /^join$/i }).click();
      await g.getByRole("button", { name: /i'm ready/i }).click();
      await page.getByRole("button", { name: /i'm ready/i }).click();
      for (const p of [page, g]) {
        await p.waitForFunction(() => window.__shot.engine()?.state === "RUNNING", null, { timeout: 30000 });
        await p.evaluate((guestSide) => {
          window.__shot.god(true);
          window.__shot.pilot({ flip: guestSide ? "front" : "back", clearLead: guestSide ? 60 : 95, rampLead: guestSide ? 20 : 0 });
        }, p === g);
      }
      await page.waitForTimeout(9000);
      await snapWhen(page, file, () => {
        const e = window.__shot.engine();
        return !e.player.isOnGround && e.player.velocityY < 0;
      });
    } finally {
      await guest.ctx.close();
    }
  },
  "07-bikes": async (page, file) => {
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(5000); // the panel animates in; shoot once it has settled
    await page.evaluate(() => window.__shot.clean());
    await page.screenshot({ path: file });
  },
  "08-crash": async (page, file) => {
    await startRun(page, { course: ["CAR"], gap: 600, god: false });
    await page.evaluate(() => window.__shot.engine().activateIddqd());
    await snapWhen(page, file, () => {
      const e = window.__shot.engine();
      const a = e.rescue.current;
      return e.state === "AMBULANCE" && !!a && a.phase === "DRIVING_IN" && Math.abs(a.x - e.player.x) > 230 && Math.abs(a.x - e.player.x) < 330;
    });
  },
};

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: true } : { channel: "chrome", headless: true },
);
let failures = 0;
for (const preset of presets) {
  const dir = join(OUT, PRESETS[preset].dir);
  mkdirSync(dir, { recursive: true });
  for (const [name, run] of Object.entries(SCENES)) {
    if (only && !only.includes(name)) continue;
    const { ctx, page } = await newPage(browser, preset);
    const raw = join(dir, `${name}.raw.png`);
    try {
      await run(page, raw, preset, browser);
      // JPEG keeps the repo light; both stores accept it, and it can't carry alpha.
      await sharp(raw).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: "4:4:4" }).toFile(join(dir, `${name}.jpg`));
      console.log("ok  ", preset, name);
    } catch (err) {
      failures += 1;
      console.log("FAIL", preset, name, err.message.split("\n")[0]);
    } finally {
      rmSync(raw, { force: true });
      await ctx.close();
    }
  }
}
await browser.close();
if (failures > 0) process.exit(1);
