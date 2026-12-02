import { GameState, ObstacleInstance, ObstacleType, TrickType, SkinDefinition } from "./types";
import {
  GROUND_RATIO,
  INITIAL_SPEED,
  SPEED_INCREASE,
  SPEED_INTERVAL,
  SCORE_PER_PX,
  MAX_SPEED_MULTIPLIER,
  FLIP_TOLERANCE,
  SKETCHY_TOLERANCE,
  PLAYER_X_RATIO,
  CRASH_SKIP_AFTER_S,
} from "./constants";
import type { GameEvent } from "./events";
import {
  FloatingText,
  updateFloatingTexts,
  processTrickLanding,
  TrickContext
} from "./TrickSystem";
import { TrickScoring } from "./TrickScoring";
import { AmbulanceSequence } from "./AmbulanceSequence";
import { createPlayer, updatePlayer, jumpPlayer, startBackflip, startFrontflip, startSuperman, startNoHander } from "./Player";
import { BiomeScenery } from "./BiomeScenery";
import { applyGameEvent, createRunStats, markUnranked } from "./RunStats";
import type { RunContext, RunStats } from "./RunStats";
import {
  drawPlayer, drawObstacle, drawFloatingText, drawAmbulance, drawReviveFlash, resolveDisplayFont,
} from "./rendering";
import type { FloatingTextStyle } from "./rendering/FloatingTextRenderer";
import { spawnObstacle, nextSpawnGap, moveObstacle, spawnGapPadding } from "./Obstacle";
import { DebugCourse } from "./DebugCourse";
import { checkCollision, checkRideableCollision } from "./Collision";
import { isRampLaunch, processRampInteractions, processRidingState } from "./RampPhysics";
import { SoundManager } from "./SoundManager";
import { EnvironmentManager } from "./environments";
import { getSkinById } from "./skins";
import { voiceCueFor } from "./voiceLines";
import {
  beginCrash, createCrashPopText, createCrashState, crashPopFor, drawCrash, holdCrashVisible, pickVariant, stepCrash, tickCrashAnim,
} from "./crashes";
import type { CrashCause } from "./crashes";
import type { MultiplayerAdapter } from "./multiplayer/MultiplayerAdapter";
import type { GhostSnapshot } from "./multiplayer/protocol";
import { drawGhostPlayer } from "./multiplayer/GhostPlayerRenderer";
import { TrickBoost } from "./multiplayer/TrickBoost";
import { Camera, MIN_CAMERA_ZOOM, getViewBounds, zoomTargetFor } from "./Camera";
import { BIG_AIR_ZOOM, BigAirTrigger } from "./BigAirTrigger";
import type { ViewBounds } from "./Camera";
import { ApproachHintTrigger } from "./ApproachHintTrigger";
import { drawHeightMarker } from "./rendering/HeightMarker";
import { drawDustPuffs } from "./rendering/DustRenderer";
import { DustPuffs, dustStrengthForFall } from "./DustPuffs";
import { computeBackingSize, quantizeRenderScale, setRenderScale } from "./rendering/resolution";
import { computeBaseTransform, computeWorldView, PILLARBOX_COLOR } from "./rendering/worldView";
import type { BaseTransform, WorldView } from "./rendering/worldView";

/** Milliseconds per 60fps frame; converts the capped `dt` into game time for the chain timers. */
const FRAME_MS = 1000 / 60;
/** The "GOD MODE" pop shown when IDDQD is typed: centred, a third of the way down, rising slowly. */
const GOD_MODE_TEXT = "GOD MODE";
const GOD_MODE_TEXT_COLOR = "#ff4444";
const GOD_MODE_TEXT_RISE = -0.8;
const GOD_MODE_TEXT_Y_RATIO = 0.35;

/** Dust burst strength at takeoff (landings scale with fall speed) and where along the rider it spawns. */
const DUST_TAKEOFF_STRENGTH = 0.5;
const DUST_REAR_X_RATIO = 0.3;

/**
 * Why the engine is paused. The loop runs only while no reason is held, so the
 * visibility hook can't un-pause a game the player paused on purpose.
 */
export type PauseReason = "user" | "hidden" | "orientation";

export type EngineCallbacks = {
  onScoreUpdate: (score: number) => void;
  onGameOver: (score: number) => void;
  onStateChange: (state: GameState) => void;
  onSpeedUpdate?: (speed: number) => void;
  /**
   * Legacy trick callback, kept alongside `onGameEvent` for the HUD's trick popup.
   * @deprecated Listen for the `trickLanded` event on `onGameEvent` instead; this goes once the React layer has moved over.
   */
  onTrickLanded?: (trickName: string, points: number, sketchy?: boolean, multiplier?: number) => void;
  /** Receives every game event (run start, tricks, crashes, ...) for React-side reactions. */
  onGameEvent?: (event: GameEvent) => void;
  /**
   * Fires whenever the set of pause reasons changes, so React can show or hide
   * the pause menu. `paused` is true while any reason is held.
   */
  onPauseChange?: (paused: boolean, reasons: readonly PauseReason[]) => void;
};

/** Optional Engine dependencies, used by multiplayer to make runs reproducible across clients. */
export interface EngineOptions {
  /**
   * Drives obstacle spawning only (type + gap), so every client seeded with the same
   * value gets the same course. Never use it for anything whose number of draws depends
   * on viewport size or frame timing (backgrounds, particles) — that would desync clients.
   */
  rng?: { random(): number };
  multiplayer?: MultiplayerAdapter;
  /**
   * Fetch the first music track as soon as the engine exists. Set it for engines that will
   * play a run (single-player, multiplayer race), not for an idle backdrop.
   */
  prefetchMusic?: boolean;
}

export class Engine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private state: GameState = GameState.IDLE;
  private envManager = new EnvironmentManager();
  private player = createPlayer(0, 0);
  /** Facts about the current run, folded from every emitted event (see `getRunStats`). */
  /** The debug biome skip was used since the last restart; keeps the run's stats unranked from start(). */
  private biomeSkipped = false;
  private runStats: RunStats = createRunStats(this.envManager.getCurrentEnvironment().id, "single");
  /** Parallax layers and weather, including the hand-off between biomes. */
  private scenery = new BiomeScenery(this.envManager.getCurrentEnvironment(), 0, 0, 0);
  private obstacles: ObstacleInstance[] = [];
  private speed: number = INITIAL_SPEED;
  private score: number = 0;
  private distance: number = 0;
  private elapsedMs: number = 0;
  /** Scene clock for animated scenery: advances only while the loop runs, so it freezes on pause. */
  private sceneMs: number = 0;
  private lastTime: number = 0;
  private speedTimer: number = 0;
  private distanceSinceLastObstacle: number = 0;
  private nextObstacleGap: number = 0;
  private rafId: number = 0;
  private pauseReasons = new Set<PauseReason>();
  private floatingTexts: FloatingText[] = [];
  /** Combo chain, grinds and combo feedback (see TrickScoring). */
  private scoring: TrickScoring;
  /** Canvas font stack for the combo meter and pop words, resolved on first use (needs the mounted DOM). */
  private displayFont: string | null = null;
  /** Resolves `displayFont` lazily; one function for the whole run, so render never allocates a closure. */
  private readonly getDisplayFont = (): string => (this.displayFont ??= resolveDisplayFont(this.canvas));
  /** Reused for every floating text drawn, instead of a fresh style object per text per frame. */
  private readonly floatingTextStyle: FloatingTextStyle = {};
  /** Window size in CSS px as last passed to `resize` (NaN until the first call so it always lays out). */
  private cssW: number = NaN;
  private cssH: number = NaN;
  /** How the window maps onto the world (scale, pillarbox bars); see worldView.ts. */
  private view: WorldView = computeWorldView(0, 0);
  /** Per-frame base transform in device pixels: world units to backing store, plus pillarbox bars. */
  private base: BaseTransform = { scaleX: 1, scaleY: 1, offsetX: 0, barPx: 0, pillarboxed: false };
  /**
   * World width and height in WORLD UNITS (not CSS px): the fixed 844 x 390 reference view,
   * grown on the axis the screen has spare. All gameplay, spawning and layout use these.
   * Names kept from when units were CSS px to keep the diff small.
   */
  private canvasW: number = 0;
  private canvasH: number = 0;
  /** y of the road surface in world units (integer, floor of canvasH * GROUND_RATIO). */
  private groundY: number = 0;
  /**
   * The world rectangle the camera can show when fully zoomed out. Spawning, culling and
   * scenery all work to it so nothing pops in or out; it only changes with the canvas size.
   */
  private widestView: ViewBounds = { left: 0, right: 0, top: 0, bottom: 0 };
  /** Where a botched landing plants the rider: the road, or the top of the obstacle landed on. */
  private landingSurfaceY = 0;
  /** Trick landing hooks, built once; `player` is refreshed each frame since restart/resize replace it. */
  private readonly trickCtx: TrickContext;
  private callbacks: EngineCallbacks;
  private readonly sound: SoundManager;
  /** The ambulance that may follow a crash, with the one-rescue-per-run rule and the IDDQD cheat. */
  private rescue: AmbulanceSequence;
  private skin: SkinDefinition = getSkinById("default");
  /** Fixed test course (`?obstacles=`) that replaces random spawning while set. */
  private debugCourse = new DebugCourse();
  private crashState = createCrashState();
  private rng: { random(): number } = { random: Math.random };
  /** `rng.random` bound once, so spawning never allocates a bound function per draw. */
  private readonly random: () => number;
  private multiplayer: MultiplayerAdapter | null = null;
  /** Zooms out for big air so the rider never leaves the screen. Render-only. */
  private camera = new Camera();
  /** Once-per-run gate for the `obstacleApproaching` onboarding hint. */
  private approachHints = new ApproachHintTrigger();
  /** Once-per-jump gate for the `bigAir` event. */
  private bigAir = new BigAirTrigger();
  /** Ground dust kicked up at takeoffs and landings (cosmetic; its own Math.random, never the seeded rng). */
  private dust = new DustPuffs();
  /** Multiplayer only: landed tricks push the rider forward so the leader stands out from the ghosts. */
  private boost: TrickBoost | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks, options?: EngineOptions) {
    this.sound = new SoundManager({ prefetchMusic: options?.prefetchMusic ?? false });
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.callbacks = callbacks;
    if (options?.rng) this.rng = options.rng;
    this.random = this.rng.random.bind(this.rng);
    if (options?.multiplayer) {
      this.multiplayer = options.multiplayer;
      this.runStats = createRunStats(this.envManager.getCurrentEnvironment().id, "multiplayer");
      this.boost = new TrickBoost();
    }
    this.trickCtx = {
      player: this.player,
      onCrash: (underRotated) => this.startCrash({ kind: "badLanding", underRotated, surfaceY: this.landingSurfaceY }),
      onAwardBonus: (label, bonus, tricks, sketchy) => this.scoring.award(label, bonus, tricks, sketchy),
    };
    // Getters, not values: the player and canvas size are replaced on restart/resize
    this.scoring = new TrickScoring({
      player: () => this.player,
      skin: () => this.skin,
      canvasW: () => this.canvasW,
      sound: this.sound,
      boost: this.boost,
      addPoints: (points) => this.addTrickPoints(points),
      emit: (event) => this.emit(event),
      addFloatingText: (text) => this.floatingTexts.push(text),
    });
    this.rescue = new AmbulanceSequence({
      multiplayer: this.multiplayer !== null,
      sound: this.sound,
      player: () => this.player,
      obstacles: () => this.obstacles,
      canvasW: () => this.canvasW,
      groundY: () => this.groundY,
      speed: () => this.speed,
      setSpeed: (speed) => {
        this.speed = speed;
        this.callbacks.onSpeedUpdate?.(speed);
      },
      setSpawnGap: (gap) => {
        this.distanceSinceLastObstacle = 0;
        this.nextObstacleGap = gap;
      },
      setState: (state) => this.setState(state),
      emit: (event) => this.emit(event),
      addFloatingText: (text) => this.floatingTexts.push(text),
    });
    this.loop = this.loop.bind(this);
    this.resize(window.innerWidth, window.innerHeight);
    this.rafId = requestAnimationFrame(this.loop);
  }

  /**
   * Re-reads the device pixel ratio and resizes the backing store to match, leaving all
   * gameplay and scenery state alone. Call it when only the pixel ratio changed (the window
   * moved to another monitor).
   */
  refreshPixelRatio(): void {
    this.updateBackingStore(this.view);
    // Resizing the backing store clears it; the loop redraws, but a paused game needs a manual redraw
    if (this.isPaused()) this.render();
  }

  /**
   * Sizes the backing store (device pixels, from the window's CSS size) and records the base
   * transform: device scale x world scale, plus the pillarbox offset. Assigning width/height
   * clears the canvas and resets context state, so it only happens on change.
   */
  private updateBackingStore(view: WorldView): void {
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio;
    const backing = computeBackingSize(this.cssW, this.cssH, dpr);
    if (this.canvas.width !== backing.width) this.canvas.width = backing.width;
    if (this.canvas.height !== backing.height) this.canvas.height = backing.height;
    this.base = computeBaseTransform(view, backing.scaleX, backing.scaleY, backing.width);
    // Module-level because sprite caches can't reach the Engine; every engine sizes to the window, so they agree.
    // Caches rasterise per world unit, so the density is device scale x world scale, quantised against resize drags.
    setRenderScale(quantizeRenderScale(backing.scale * view.scale));
  }

  /**
   * Lays the game out for a window size.
   * @param w - Window width in CSS px (not world units).
   * @param h - Window height in CSS px (not world units).
   */
  resize(w: number, h: number): void {
    // Same CSS size (e.g. a zoom or monitor change that fires resize): refresh pixels only
    if (w === this.cssW && h === this.cssH) {
      this.refreshPixelRatio();
      return;
    }
    this.cssW = w;
    this.cssH = h;
    const view = computeWorldView(w, h);
    this.view = view;
    this.updateBackingStore(view);
    // Only the backing store/base transform changed (e.g. dragging an ultrawide window): the world itself is identical
    if (view.worldW === this.canvasW && view.worldH === this.canvasH) {
      if (this.isPaused()) this.render();
      return;
    }
    const prevGroundY = this.groundY;
    this.canvasW = view.worldW;
    this.canvasH = view.worldH;
    this.groundY = Math.floor(this.canvasH * GROUND_RATIO);
    this.widestView = getViewBounds(MIN_CAMERA_ZOOM, this.canvasW, this.canvasH, this.groundY);
    // Rebuilt for the new size; mid-transition it jumps straight to the incoming biome
    this.scenery.reset(this.envManager.getTargetEnvironment(), this.canvasW, this.canvasH, this.groundY);
    if (this.state === GameState.IDLE) {
      this.player = createPlayer(this.groundY, this.canvasW);
    } else {
      // Everything standing (or lying) on the road moves with it, so nothing floats or sinks;
      // this includes the crashed rider on the crash and game-over screens
      const dy = this.groundY - prevGroundY;
      this.player.y = Math.min(this.player.y + dy, this.groundY - this.player.height);
      // The rider's home x follows the width (the camera pivots on it); the multiplayer boost sets x each frame
      if (!this.boost) this.player.x = Math.floor(this.canvasW * PLAYER_X_RATIO);
      for (const obs of this.obstacles) obs.y += dy;
      for (const ft of this.floatingTexts) ft.y += dy;
      this.dust.clear();
      this.rescue.shiftY(dy);
      this.shiftCrashBy(dy);
    }
    // The loop is stopped while paused; setting the canvas size cleared it, so redraw the frozen frame.
    if (this.isPaused()) this.render();
  }

  /** Where and how the run is played, for the stats reducer (a runStart resets them with this). */
  private runContext(): RunContext {
    return { biome: this.envManager.getCurrentEnvironment().id, mode: this.multiplayer ? "multiplayer" : "single" };
  }

  /**
   * Resumes a suspended or interrupted audio context and repeats a music start that gave up.
   * Call it synchronously inside real user gestures (touchend, key press, pause-menu Resume
   * press): iOS only honours resume() there. A no-op when audio is already running.
   */
  unlockAudio(): void {
    this.sound.unlockAudio();
  }

  /**
   * Facts about the current run so far. Valid from `restart()` (an empty run in the starting
   * biome, so the start screen never shows the previous run) through game over, where it
   * holds the finished run until the next restart. Deeply read-only; replaced, never mutated,
   * as events arrive, so hold on to the result only for a moment.
   */
  getRunStats(): RunStats {
    return this.runStats;
  }

  start(): void {
    if (this.state !== GameState.IDLE) return;
    this.state = GameState.RUNNING;
    this.nextObstacleGap = nextSpawnGap(this.speed, this.elapsedMs, this.random);
    this.sound.startMusic();
    // First user gesture: the one place the voice clips may be fetched and decoded
    this.sound.voice.preload();
    this.callbacks.onStateChange(this.state);
    this.emit({ type: "runStart", ranked: !this.rescue.cheatActive && !this.debugCourse.active });
    if (this.biomeSkipped) this.runStats = markUnranked(this.runStats);
  }

  restart(): void {
    // Drop only the player's pause: a phone still held in portrait (or a hidden tab) keeps the game frozen.
    const wasPaused = this.isPaused();
    const hadUserPause = this.pauseReasons.delete("user");
    this.rescue.reset();
    this.scoring.reset();
    this.sound.reset();
    this.state = GameState.IDLE;
    this.speed = INITIAL_SPEED;
    this.score = 0;
    this.distance = 0;
    this.elapsedMs = 0;
    this.speedTimer = 0;
    this.lastTime = 0;
    this.distanceSinceLastObstacle = 0;
    this.nextObstacleGap = 0;
    this.debugCourse.reset();
    this.obstacles = [];
    this.floatingTexts = [];
    this.envManager.reset();
    this.biomeSkipped = false;
    const { biome, mode } = this.runContext();
    this.runStats = createRunStats(biome, mode);
    this.boost?.reset();
    this.camera.reset();
    this.approachHints.reset();
    this.bigAir.reset();
    this.dust.clear();
    this.player = createPlayer(this.groundY, this.canvasW);
    this.scenery.reset(this.envManager.getCurrentEnvironment(), this.canvasW, this.canvasH, this.groundY);
    this.callbacks.onScoreUpdate(0);
    this.callbacks.onStateChange(this.state);
    if (wasPaused && !this.isPaused()) {
      // The loop was stopped by the pause; bring it back for the fresh run.
      this.lastTime = 0;
      this.rafId = requestAnimationFrame(this.loop);
    }
    if (hadUserPause) this.notifyPauseChange();
  }

  /** Kicks up a dust burst under the rider's rear wheel at the given surface height. */
  private puffDust(surfaceY: number, strength: number): void {
    this.dust.spawn(this.player.x + this.player.width * DUST_REAR_X_RATIO, surfaceY, strength);
  }

  jump(): void {
    if (this.state === GameState.IDLE) {
      this.start();
      return;
    }
    if (this.state === GameState.RUNNING) {
      const prevCount = this.player.jumpCount;
      const wasOnSurface = this.player.isOnGround || this.player.ridingObstacle !== null;
      jumpPlayer(this.player);
      if (this.player.jumpCount > prevCount) {
        this.sound.playJump(prevCount === 1);
        if (wasOnSurface) this.puffDust(this.player.y + this.player.height, DUST_TAKEOFF_STRENGTH);
        if (prevCount === 0 && isRampLaunch(true, this.player)) this.sound.playRampLaunch();
      }
      // Jumping off the top ends the grind right away rather than on the next frame
      if (this.scoring.grinding && !this.player.ridingObstacle) this.scoring.endGrind();
    } else if (this.state === GameState.CRASHING) {
      this.skipCrash();
    }
  }

  backflip(): void {
    if (this.state !== GameState.RUNNING) return;
    if (startBackflip(this.player)) this.sound.playTrickSwoosh();
  }

  frontflip(): void {
    if (this.state !== GameState.RUNNING) return;
    if (startFrontflip(this.player)) this.sound.playTrickSwoosh();
  }

  superman(): void {
    if (this.state !== GameState.RUNNING) return;
    if (startSuperman(this.player)) this.sound.playTrickSwoosh();
  }

  noHander(): void {
    if (this.state !== GameState.RUNNING) return;
    if (startNoHander(this.player)) this.sound.playTrickSwoosh();
  }

  /**
   * One animation frame. Time units, by convention throughout the engine:
   * - `rawDt`: real milliseconds since the last frame (uncapped) — clocks that must track
   *   wall time (run clock, speed-up schedule, crash length, ambulance phases, camera).
   * - `dt`: the same in 60fps frame units (1 = one 60fps frame), capped at 3 so a tab switch
   *   can't spiral — anything that moves (physics, scrolling, floating texts).
   * - `dtMs`: `dt` back in milliseconds (capped game time) — timers that should freeze with
   *   the game, like the combo chain and the grind; computed once per frame in `update`.
   */
  private loop(timestamp: number): void {
    if (this.lastTime === 0) this.lastTime = timestamp;
    const rawDt = timestamp - this.lastTime;
    this.lastTime = timestamp;
    this.sceneMs += rawDt;
    // Normalize to 60fps units — dt=1 at 60fps, capped to avoid spiral on tab switch
    const dt = Math.min(rawDt / FRAME_MS, 3);

    const frameState = this.state;
    if (frameState === GameState.RUNNING) {
      this.update(dt, rawDt);
    } else if (frameState === GameState.CRASHING) {
      this.updateCrash(dt, rawDt);
    } else if (frameState === GameState.AMBULANCE) {
      this.updateAmbulance(dt, rawDt);
    }

    // After the revive the ambulance drives off on its own, even if the rider crashes
    // again meanwhile (skipped on the frame it already ran above)
    if (frameState !== GameState.AMBULANCE) this.rescue.driveOut(dt, rawDt);

    // Dust ages in every state (a crash-landing puff finishes) but only scrolls while the world moves
    this.dust.update(dt, frameState === GameState.RUNNING ? this.speed : 0);
    this.camera.update(rawDt, this.state === GameState.RUNNING ? this.player.y : null, this.groundY);
    this.render();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private update(dt: number, rawDt: number): void {
    // Multiplayer: the server counted us out (e.g. tab hidden too long) — crash out now
    if (this.multiplayer?.isLocalEliminated()) {
      this.startCrash({ kind: "eliminated" });
      return;
    }

    // Capped game time in ms for the timers that freeze with the game (see the convention at `loop`)
    const dtMs = dt * FRAME_MS;
    // Spawning, culling and scenery all work to the widest zoomed-out view, so nothing pops in or out on screen
    const widestView = this.widestView;
    this.progressBiomes(dt, widestView);
    this.progressSpeed(rawDt);
    this.addDistance(dt);

    // Update player and background
    const wasAirborne = !this.player.isOnGround;
    const prevPlayerY = this.player.y;
    const wasBackflipping = this.player.isBackflipping;
    const prevVelocityY = this.player.velocityY;
    const prevBackflipAngle = this.player.backflipAngle;
    const prevFlipDirection = this.player.flipDirection;
    updatePlayer(this.player, dt, this.groundY, this.speed);
    if (this.boost) {
      this.boost.update(rawDt);
      this.player.x = this.canvasW * (PLAYER_X_RATIO + this.boost.offset);
    }
    this.scenery.update(this.speed, dt, widestView.left);

    const FULL_FLIP = Math.PI * 2;
    const trickCtx = this.trickCtx;
    trickCtx.player = this.player;
    this.landingSurfaceY = this.groundY;
    // Spawned after the ramp step below, so a landing on a ramp is painted at the rider's wheels, not the road
    let groundLandingDust = -1;

    // Trick landing checks — unified to support combos (pose + flip simultaneously)
    if (wasAirborne && this.player.isOnGround) {
      const hadFlip = wasBackflipping;
      const hadPose = this.player.activeTrick !== TrickType.NONE;
      this.landingSurfaceY = Math.min(this.groundY, this.player.y + this.player.height);
      groundLandingDust = dustStrengthForFall(prevVelocityY);
      if (processTrickLanding(trickCtx, hadFlip, hadPose, prevBackflipAngle, prevFlipDirection, FULL_FLIP, FLIP_TOLERANCE, SKETCHY_TOLERANCE)) return;
      this.sound.playLandThump();
    }

    if (this.bigAir.update(zoomTargetFor(this.player.y, this.groundY) <= BIG_AIR_ZOOM, this.player.isOnGround)) {
      this.emit({ type: "bigAir" });
    }

    this.scoring.tick(dtMs, dt);

    // Update floating texts (float up + fade out)
    updateFloatingTexts(this.floatingTexts, dt);

    this.updateObstacles(dt, widestView);
    this.emitApproachHints();

    // Ramp interaction (before collision checks)
    const onSurface = this.player.isOnGround || this.player.ridingObstacle !== null;
    processRampInteractions(this.player, this.obstacles, this.groundY, dt);
    processRidingState(this.player);
    if (groundLandingDust >= 0) this.puffDust(this.player.y + this.player.height, groundLandingDust);
    if (isRampLaunch(onSurface, this.player)) {
      this.sound.playRampLaunch();
      this.puffDust(this.player.y + this.player.height, DUST_TAKEOFF_STRENGTH);
    }
    this.scoring.updateGrind(dtMs, dt);

    // Collision detection
    for (const obs of this.obstacles) {
      if (this.player.ridingObstacle === obs) continue;
      if (obs.ramp) continue; // ramps never crash

      if (obs.rideable) {
        const result = checkRideableCollision(this.player, obs, prevPlayerY);
        if (result === "crash") {
          this.startCrash({ kind: "obstacle", obstacle: obs });
          return;
        }
        if (result === "land_on_top") {
          // Check trick landing on rideable (combo-aware)
          const landFlip = this.player.isBackflipping;
          const landPose = this.player.activeTrick !== TrickType.NONE;
          this.landingSurfaceY = obs.y;
          this.puffDust(obs.y, dustStrengthForFall(prevVelocityY));
          if (processTrickLanding(trickCtx, landFlip, landPose, this.player.backflipAngle, this.player.flipDirection, FULL_FLIP, FLIP_TOLERANCE, SKETCHY_TOLERANCE)) return;
          this.sound.playLandThump();
          this.player.ridingObstacle = obs;
          this.player.y = obs.y - this.player.height;
          this.player.velocityY = 0;
          this.player.isOnGround = false;
          this.player.jumpCount = 0;
          this.scoring.beginGrind(obs);
        }
      } else {
        if (checkCollision(this.player, obs)) {
          this.startCrash({ kind: "obstacle", obstacle: obs });
          return;
        }
      }
    }

    // Multiplayer: snapshots go out at ~15 Hz, so don't build one on the frames that won't send
    if (this.multiplayer?.shouldSend(performance.now())) {
      this.multiplayer.sendLocalState(this.buildSnapshot());
    }
  }

  /** Advances the biome schedule: announces a new biome, crossfades music, hands the scenery over. */
  private progressBiomes(dt: number, widestView: ViewBounds): void {
    const envResult = this.envManager.update(dt, this.elapsedMs);
    if (envResult.biomeStarted) this.emit({ type: "biomeChanged", biome: envResult.biomeStarted });
    if (envResult.musicPreload) this.sound.preloadMusic(envResult.musicPreload);
    if (envResult.musicCrossfade) {
      this.sound.crossfadeTo(envResult.musicCrossfade.track, envResult.musicCrossfade.durationMs);
    }
    if (envResult.transitionStarted) {
      const { from, to } = envResult.transitionStarted;
      const scrollPx = this.scenery.beginBiomeChange(from, to, widestView);
      // Time the colour blend to the buildings arriving, at the current scroll speed
      this.envManager.setTransitionDuration(scrollPx / (this.speed * to.background.buildingSpeedRatio));
    }
    if (envResult.transitionEnded) this.scenery.endBiomeChange();
  }

  /** Run clock and the stepwise speed-up (capped at MAX_SPEED_MULTIPLIER). */
  private progressSpeed(rawDt: number): void {
    this.speedTimer += rawDt;
    this.elapsedMs += rawDt;
    if (this.speedTimer >= SPEED_INTERVAL) {
      this.speedTimer -= SPEED_INTERVAL;
      this.speed *= 1 + SPEED_INCREASE;
      const maxSpeed = INITIAL_SPEED * MAX_SPEED_MULTIPLIER;
      if (this.speed > maxSpeed) this.speed = maxSpeed;
      this.callbacks.onSpeedUpdate?.(this.speed);
    }
  }

  /** Distance travelled this frame, and the score it earns. */
  private addDistance(dt: number): void {
    this.distance += this.speed * dt;
    const newScore = Math.floor(this.distance / SCORE_PER_PX);
    if (newScore !== this.score) {
      this.score = newScore;
      this.callbacks.onScoreUpdate(this.score);
    }
  }

  /** Trick points paid by TrickScoring; distance follows so distance scoring continues from the new total. */
  private addTrickPoints(points: number): void {
    this.score += points;
    this.distance = this.score * SCORE_PER_PX;
    this.callbacks.onScoreUpdate(this.score);
  }

  /** Tells the UI when the first ramp / rideable of the run is close, for the one-time hints. */
  private emitApproachHints(): void {
    // Nobody shows the hints in multiplayer or on the debug course; once both fired there is nothing left to find
    if (this.multiplayer || this.debugCourse.active || this.approachHints.done) return;
    const riderFront = this.player.x + this.player.width;
    for (const obs of this.obstacles) {
      const kind = obs.ramp ? "ramp" : obs.rideable ? "rideable" : null;
      if (kind && this.approachHints.update(kind, obs.x - riderFront)) this.emit({ type: "obstacleApproaching", kind });
    }
  }

  /** Moves obstacles, culls the ones left behind and spawns the next one when its gap is covered. */
  private updateObstacles(dt: number, widestView: ViewBounds): void {
    // Move, then compact in place (no per-frame array): keep what is still inside the widest view
    const obstacles = this.obstacles;
    let kept = 0;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      moveObstacle(obs, this.speed, dt, this.player.x);
      if (obs.x + obs.width > widestView.left) obstacles[kept++] = obs;
    }
    obstacles.length = kept;

    // KNOWN multiplayer misalignment (documented, not fixed; changing it would shift the reference phone's
    // first-obstacle timing, which is the owner's call): spawn x comes from the widest visible edge, which
    // grows with world width. Rider-to-spawn distance is 4/3 * worldW + 60 (minus rider x rounding):
    // about 1186 units at 844 wide, about 1308 at 936 wide. Clients with different world widths therefore
    // meet the same obstacle ~122 units apart (~0.4 s at base speed), and a ghost drawn by x ratio looks that
    // much early or late relative to obstacles. Before the virtual viewport this was 1400+ units desktop vs phone.
    this.distanceSinceLastObstacle += this.speed * dt;
    const gap = this.debugCourse.active ? this.debugCourse.spawnGap : this.nextObstacleGap;
    if (this.distanceSinceLastObstacle < gap) return;
    if (this.debugCourse.active) {
      this.obstacles.push(this.debugCourse.spawn(widestView.right, this.groundY, this.player.x));
    } else {
      const spawned = spawnObstacle(widestView.right, this.groundY, this.envManager.getBiomeElapsedMs(this.elapsedMs), this.envManager.getCurrentEnvironment(), this.player.x, this.random);
      this.obstacles.push(spawned);
      this.nextObstacleGap = nextSpawnGap(this.speed, this.elapsedMs, this.random) + spawnGapPadding(spawned);
    }
    this.distanceSinceLastObstacle = 0;
  }

  /**
   * Begins a crash. What was hit picks the animation; the ambulance is decided here too
   * so the player may skip the animation when none is coming.
   * @param cause - What the rider crashed into (an obstacle, a botched landing, an elimination).
   */
  private startCrash(cause: CrashCause): void {
    // Crashes are local only (multiplayer ghosts just fade), so Math.random is safe here
    const variant = pickVariant(cause, Math.random);
    this.emit({ type: "crash", variant });
    // A crash ends the chain without paying a cash-in; a revive starts a fresh one
    this.scoring.onCrash();
    this.state = GameState.CRASHING;
    this.sound.stopMusic();
    this.sound.playCrash(variant);
    beginCrash(this.crashState, variant, { player: this.player, speed: this.speed, groundY: this.groundY, cause });
    this.rescue.decideOnCrash();
    this.floatingTexts.push(
      createCrashPopText(crashPopFor(variant), { x: this.player.x + this.player.width / 2 + 18, y: this.player.y - 36 }, this.canvasW),
    );
    this.callbacks.onStateChange(this.state);
  }

  /**
   * Cuts a crash animation short and goes on to game over. Only allowed once the crash has
   * played for a moment, and never when an ambulance is coming: that always plays out.
   */
  private skipCrash(): void {
    if (this.state !== GameState.CRASHING || this.isPaused() || this.rescue.pending) return;
    if (this.crashState.elapsed < CRASH_SKIP_AFTER_S) return;
    // The boings and rustles are timed to the animation being skipped
    this.sound.stopCrashSounds();
    this.gameOver();
  }

  private gameOver(): void {
    // In multiplayer: no ambulance — go straight to game over and notify server
    if (this.multiplayer) {
      this.multiplayer.sendCrashed(this.score);
      this.finalGameOver();
      return;
    }
    if (this.rescue.begin()) {
      holdCrashVisible(this.crashState); // Keep ragdoll visible (alpha ~1)
    } else {
      this.finalGameOver();
    }
  }

  private finalGameOver(): void {
    this.setState(GameState.GAME_OVER);
    this.callbacks.onGameOver(this.score);
  }

  /** Switches the run state and tells React. */
  private setState(state: GameState): void {
    this.state = state;
    this.callbacks.onStateChange(state);
  }

  private updateAmbulance(dt: number, rawDt: number): void {
    if (!this.rescue.current) return;

    updateFloatingTexts(this.floatingTexts, dt);

    // The crashed rider keeps wiggling while the ambulance drives up
    if (this.rescue.riderStillDown) tickCrashAnim(this.crashState, rawDt);

    this.rescue.update(dt, rawDt);
  }

  /**
   * Moves the crashed rider and bike with the road on resize, together with the variant's
   * anchor points (the surface the head is planted in, the branch, the car roof) so the
   * animation keeps settling where it should. Harmless while no crash is on screen.
   */
  private shiftCrashBy(dy: number): void {
    const cs = this.crashState;
    cs.riderY += dy;
    cs.bikeY += dy;
    const data = cs.data;
    switch (data.kind) {
      case "classic": break;
      case "faceplant": data.startY += dy; data.surfaceY += dy; break;
      case "treeHang": data.startY += dy; data.hookY += dy; data.tree.y += dy; break;
      case "carBonk": data.startY += dy; data.roofY += dy; break;
    }
  }

  private updateCrash(dt: number, rawDt: number): void {
    // The pop word ("SPLAT!") has to keep floating and fading while the crash plays
    updateFloatingTexts(this.floatingTexts, dt);
    if (stepCrash(this.crashState, dt, rawDt, this.groundY)) {
      this.gameOver();
    }
  }

  /**
   * Single exit for game events. Internal reactions are routed here first, then
   * React is told through `callbacks.onGameEvent`. Keeps feature code ignorant of
   * who listens.
   */
  private emit(event: GameEvent): void {
    this.runStats = applyGameEvent(this.runStats, event, this.runContext());
    const cue = voiceCueFor(event);
    if (cue) this.sound.voice.say(cue.event, { variant: cue.variant });
    if (event.type === "trickLanded") {
      this.callbacks.onTrickLanded?.(event.label, event.points, event.sketchy, event.multiplier);
    }
    this.callbacks.onGameEvent?.(event);
  }

  private render(): void {
    const { ctx, canvasW, canvasH, groundY } = this;
    const palette = this.envManager.getCurrentPalette();
    const biomeFade = this.envManager.getTransitionFade();
    const riderGear = this.envManager.getRiderGear();
    // Absolute (not relative) so it also recovers from the state reset a canvas resize causes.
    // Clear the whole backing store (bars included) in device pixels first.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const { width: devW, height: devH } = this.canvas;
    ctx.clearRect(0, 0, devW, devH);
    const { pillarboxed, barPx } = this.base;
    if (pillarboxed) {
      // Whole store gets the bar colour, so even when the bars round to 0 px (window barely past
      // the max aspect) any uncovered sub-pixel sliver is #18181b, the page colour, not transparent.
      ctx.save();
      ctx.fillStyle = PILLARBOX_COLOR;
      ctx.fillRect(0, 0, devW, devH);
      if (barPx > 0) {
        // The clip keeps scene overdraw (zoomed-out camera, shake, ghosts) out of the bars
        ctx.beginPath();
        ctx.rect(barPx, 0, devW - barPx * 2, devH);
        ctx.clip();
      }
    }
    // Everything below draws in world units: device scale x world scale, plus the pillarbox offset.
    // Order: this base, then crash shake, then camera zoom (each applied on top of the last).
    ctx.setTransform(this.base.scaleX, 0, 0, this.base.scaleY, this.base.offsetX, 0);

    const crashing = this.state === GameState.CRASHING;
    if (crashing) {
      ctx.save();
      ctx.translate(this.crashState.shakeOffsetX, this.crashState.shakeOffsetY);
    }

    // World layers draw under the camera zoom; particles are a screen-space weather overlay
    const view = getViewBounds(this.camera.zoom, canvasW, canvasH, groundY);
    ctx.save();
    this.camera.apply(ctx, canvasW, groundY);
    this.scenery.drawWorld(ctx, view, palette, this.envManager.getSkylines(), this.envManager.getRoadOverlays(), biomeFade, this.sceneMs);
    ctx.restore();
    this.scenery.drawWeather(ctx, biomeFade);
    ctx.save();
    this.camera.apply(ctx, canvasW, groundY);
    for (const obs of this.obstacles) {
      drawObstacle(ctx, obs, palette, this.sceneMs);
    }

    drawDustPuffs(ctx, this.dust, palette.road);

    // Draw ghost players (multiplayer)
    if (this.multiplayer) {
      const ghosts = this.multiplayer.getGhostPlayers();
      for (const ghost of ghosts) {
        drawGhostPlayer(ctx, ghost, this.groundY, this.canvasW, riderGear);
      }
    }

    const ambulance = this.rescue.current;
    const ambulancePreRevive = this.state === GameState.AMBULANCE && this.rescue.riderStillDown;

    // The ambulance sits in the far lane: drawn behind the rider so it can drive out past them.
    if (ambulance) drawAmbulance(ctx, ambulance);

    if (crashing || ambulancePreRevive || this.state === GameState.GAME_OVER) {
      drawCrash(ctx, this.crashState, { skin: this.skin, palette, groundY });
    } else {
      drawPlayer(ctx, this.player, this.skin, riderGear);
      this.scoring.drawSparks(ctx);
    }

    const style = this.floatingTextStyle;
    for (const ft of this.floatingTexts) {
      style.rotation = ft.rotation;
      style.outline = ft.outline;
      style.pop = ft.pop;
      style.fontFamily = ft.pop ? this.getDisplayFont() : undefined;
      drawFloatingText(ctx, ft.text, ft.x, ft.y, ft.opacity, ft.color, ft.size, style);
    }
    ctx.restore();

    if (ambulance && ambulance.reviveFlashOpacity > 0) {
      drawReviveFlash(ctx, ambulance.reviveFlashOpacity, canvasW, canvasH);
    }

    // Launch higher than the zoomed-out camera can show: pin a height marker to the top edge
    if (this.state === GameState.RUNNING) {
      const top = this.camera.toScreen(this.player.x + this.player.width / 2, this.player.y, canvasW, groundY);
      if (top.y < 0) {
        drawHeightMarker(ctx, top.x, groundY - (this.player.y + this.player.height), canvasW);
      }
    }

    if (crashing) {
      ctx.restore();
    }

    // Combo overlay in screen space, never shaken
    this.scoring.drawOverlay(ctx, canvasW, canvasH, this.state === GameState.RUNNING, this.getDisplayFont);
    if (pillarboxed) ctx.restore();
  }

  private buildSnapshot(): GhostSnapshot {
    const p = this.player;
    return {
      t: performance.now(),
      // Measured in world units up from the road (same unit on every device, whatever its world height), so heights compare directly between devices
      h: this.groundY - p.y,
      og: p.isOnGround,
      wr: p.wheelRotation,
      bt: p.bikeTilt,
      rl: p.riderLean,
      rc: p.riderCrouch,
      lt: p.legTuck,
      ba: p.backflipAngle,
      fd: p.flipDirection,
      at: p.activeTrick,
      tp: p.trickProgress,
      s: this.score,
      // A ratio of this client's world width (844..936); the receiver multiplies by its own width, so a ghost sits at the
      // same screen fraction. In world units that differs by up to 11% of x (about 18 units at the home x: 0.2*844 vs 0.2*936).
      // The bigger offset is obstacle timing: see the spawn-distance note in updateObstacles.
      x: p.x / this.canvasW,
    };
  }


  getState(): GameState {
    return this.state;
  }
  /**
   * Edy's voice line for a moment only React can detect (the engine knows neither the saved
   * best score nor the unlock thresholds). Plays through the same rules as engine events, except
   * that it waits for a line still playing (usually the crash line at game over) instead of being dropped.
   * @param moment - "newBest" at game over with a personal best, "skinUnlocked" when a bike unlocks mid-run.
   */
  announce(moment: "newBest" | "skinUnlocked"): void {
    this.sound.voice.say(moment, { wait: true });
  }

  /** Plays the in-run "bike unlocked" chime (respects the SFX mute). */
  playUnlockChime(): void {
    this.sound.playUnlock();
  }
  activateIddqd(): void {
    this.runStats = markUnranked(this.runStats);
    this.rescue.activateCheat(this.state === GameState.CRASHING);
    this.floatingTexts.push({
      text: GOD_MODE_TEXT,
      x: this.canvasW / 2,
      y: this.canvasH * GOD_MODE_TEXT_Y_RATIO,
      opacity: 1,
      velocityY: GOD_MODE_TEXT_RISE,
      color: GOD_MODE_TEXT_COLOR,
    });
  }

  /**
   * Adds a pause reason; the first one stops the loop and the sound.
   * A "user" pause is only allowed mid-run (RUNNING/AMBULANCE), never on the
   * idle, crash or game-over screens.
   */
  pause(reason: PauseReason): void {
    if (reason === "user" && this.state !== GameState.RUNNING && this.state !== GameState.AMBULANCE) return;
    if (this.pauseReasons.has(reason)) return;
    const wasPaused = this.isPaused();
    this.pauseReasons.add(reason);
    if (!wasPaused) {
      cancelAnimationFrame(this.rafId);
      this.sound.voice.stop();
      if (this.state === GameState.RUNNING) {
        this.sound.pauseMusic();
        this.sound.stopGrind();
      } else if (this.state === GameState.CRASHING) {
        this.sound.stopCrashSounds();
      } else if (this.state === GameState.AMBULANCE) {
        this.rescue.pauseSiren();
      }
    }
    this.notifyPauseChange();
  }

  /** Removes a pause reason; the loop and sound restart once no reason is left. */
  resume(reason: PauseReason): void {
    if (!this.pauseReasons.delete(reason)) return;
    if (!this.isPaused()) {
      this.lastTime = 0; // reset so dt doesn't spike after a long pause
      this.rafId = requestAnimationFrame(this.loop);
      if (this.state === GameState.RUNNING) {
        this.sound.resumeMusic();
        if (this.scoring.grinding) this.sound.startGrind();
      } else if (this.state === GameState.AMBULANCE) {
        this.rescue.resumeSiren();
      }
    }
    this.notifyPauseChange();
  }

  /** True while any pause reason is held. */
  isPaused(): boolean {
    return this.pauseReasons.size > 0;
  }

  /** True if this specific reason is currently held. */
  isPausedBy(reason: PauseReason): boolean {
    return this.pauseReasons.has(reason);
  }

  private notifyPauseChange(): void {
    this.callbacks.onPauseChange?.(this.isPaused(), [...this.pauseReasons]);
  }

  setMusicMuted(muted: boolean): void {
    this.sound.setMusicMuted(muted);
  }

  setSfxMuted(muted: boolean): void {
    this.sound.setSfxMuted(muted);
    // Muting stops the scrape inside the sound manager; bring it back if unmuted mid-grind
    if (!muted && this.scoring.grinding && this.state === GameState.RUNNING && !this.isPaused()) this.sound.startGrind();
  }

  setSkin(skin: SkinDefinition): void {
    this.skin = skin;
  }

  setDebugObstacles(sequence: ObstacleType[] | null, gap?: number): void {
    this.debugCourse.set(sequence, gap);
  }

  forceNextBiome(): void {
    this.biomeSkipped = true;
    this.runStats = markUnranked(this.runStats);
    const result = this.envManager.forceNextBiome();
    if (result.biomeStarted) this.emit({ type: "biomeChanged", biome: result.biomeStarted });
    if (result.musicCrossfade) {
      this.sound.crossfadeTo(result.musicCrossfade.track, result.musicCrossfade.durationMs);
    }
    // Debug skip: swap the scenery straight to the biome being entered
    this.scenery.reset(this.envManager.getTargetEnvironment(), this.canvasW, this.canvasH, this.groundY);
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.sound.destroy();
  }
}
