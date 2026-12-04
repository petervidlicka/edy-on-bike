"use client";

import { useRef, useEffect, useCallback, useState } from "react";
import { GameState, ObstacleType } from "@/game/types";
import type { GameEvent } from "@/game/events";
import type { RunStats } from "@/game/RunStats";
import { getSkinById } from "@/game/skins";
import { loadSkinState } from "@/game/storage";
import { StartScreen } from "./StartScreen";
import { HUD } from "./HUD";
import { GameOverScreen } from "./GameOverScreen";
import { PauseMenu } from "./PauseMenu";
import { UnlockToast } from "./UnlockToast";
import { OnboardingHint } from "./OnboardingHint";
import { MissionToast } from "./MissionToast";
import { MissionSlots } from "./MissionSlots";
import { DebugControls } from "./DebugControls";
import { useHapticFeedback } from "@/hooks/useHapticFeedback";
import { haptic } from "@/lib/haptics";
import { startRun } from "@/lib/leaderboardClient";
import { track } from "@/lib/analytics";
import { useUnlockToast } from "@/hooks/useUnlockToast";
import { useOnboardingHints } from "@/hooks/useOnboardingHints";
import { useMissions } from "@/hooks/useMissions";

import { useCheatCode } from "@/hooks/useCheatCode";
import { useDebugObstaclesFlag } from "@/hooks/useDebugObstaclesFlag";
import { usePauseOnHidden } from "@/hooks/usePauseOnHidden";
import { useGameEngine } from "@/hooks/useGameEngine";
import { useEngineInput } from "@/hooks/useEngineInput";
import { useSavedSkinState, recordBestScore, unlockAllSkins } from "@/hooks/useSavedSkinState";

/**
 * ?obstacles=debug course: ramps and rideables for grinds, then one of each crash-variant
 * trigger (trees, a hatchback, a van, a low sports car). Jump a trick and land it badly for the faceplant.
 */
const DEBUG_OBSTACLE_SEQUENCE = [
  ObstacleType.STRAIGHT_RAMP, ObstacleType.CURVED_RAMP,
  ObstacleType.SHIPPING_CONTAINER, ObstacleType.CONTAINER_WITH_RAMP, ObstacleType.BUS_STOP,
  ObstacleType.SMALL_TREE, ObstacleType.TALL_TREE, ObstacleType.GIANT_TREE,
  ObstacleType.CAR, ObstacleType.DELIVERY_VAN, ObstacleType.PORSCHE_911,
];

/**
 * The single-player game: owns the canvas and engine, and swaps the start, HUD,
 * pause and game-over overlays as the run moves through its states.
 * @example
 * <OrientationGuard><GameCanvas /></OrientationGuard>
 */
export function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<GameState>(GameState.IDLE);
  // True while the player (or a hidden tab promoted to one) holds a "user" pause
  const [userPaused, setUserPaused] = useState(false);
  const [previousBest, setPreviousBest] = useState(0);
  // The finished run's stats, for the game-over run card
  const [runStats, setRunStats] = useState<RunStats | null>(null);
  // ?obstacles=debug flag — off during prerender/hydration, then read from the URL
  const [debugObstacles, toggleDebugObstacles] = useDebugObstaclesFlag();

  // Saved skin state — defaults during prerender/hydration, then the stored value
  const [skinState, chooseSkin] = useSavedSkinState();
  const { bestScore, cheatUnlocked, selectedSkinId } = skinState;

  const { onGameEvent: hapticsOnGameEvent, vibrationOn, toggleVibration } = useHapticFeedback();

  // Leaderboard ticket for the current run (see startRun); null when the run can't be ranked
  const [runTicket, setRunTicket] = useState<Promise<string | null> | null>(null);

  // One-time hints: off on the debug course (the engine also skips its approach events there)
  // and while the pause menu is up. userPaused is declared above.
  const { onGameEvent: hintsOnGameEvent, hint } = useOnboardingHints(gameState, userPaused, !debugObstacles);

  const onGameEvent = useCallback((event: GameEvent) => {
    hapticsOnGameEvent(event);
    hintsOnGameEvent(event);
    // Debug courses and cheat runs still play, they just never reach the public board.
    // The engine decides: it also owns the restart paths (pause menu included) that clear a cheat.
    if (event.type === "runStart") {
      setRunTicket(event.ranked ? startRun() : null);
      track({ name: "game_started", props: { ranked: event.ranked, skin_id: loadSkinState().selectedSkinId } });
    }
  }, [hapticsOnGameEvent, hintsOnGameEvent]);

  const { engineRef, stats, finalScore, trickFeedback, musicMuted, sfxMuted, toggleMusic, toggleSfx } =
    useGameEngine(canvasRef, {
      createEngineOptions: () => ({ prefetchMusic: true }),
      onGameOver: (finalScore, engine) => {
        setGameState(GameState.GAME_OVER);
        const finishedRun = engine.getRunStats();
        setRunStats(finishedRun);
        // Remember the best from before this run so the unlock bar can animate from it
        const saved = loadSkinState();
        const savedBest = saved.bestScore;
        setPreviousBest(savedBest);
        // Same rule as the game-over header's "New personal best!" line
        const newBest = finalScore > 0 && finalScore >= savedBest;
        if (newBest) {
          haptic("success");
          engine.announce("newBest");
        }
        recordBestScore(finalScore);
        track({
          name: "game_over",
          props: {
            score: finalScore,
            ranked: finishedRun.ranked,
            new_best: newBest,
            skin_id: saved.selectedSkinId,
            biomes_reached: finishedRun.biomes.length,
            crashes: finishedRun.crashes.total,
            revives: finishedRun.revives,
          },
        });
      },
      onStateChange: setGameState,
      onGameEvent,
      onPauseChange: (_paused, reasons) => setUserPaused(reasons.includes("user")),
    });

  const unlockToast = useUnlockToast(engineRef, gameState, stats, bestScore, cheatUnlocked);

  // Missions: the mission toast waits while the unlock toast holds the lane
  const missions = useMissions({
    engineRef, stats, gameState, finalScore, paused: userPaused, toastHeld: unlockToast !== null,
  });

  // HUD handlers, created once: the HUD and its buttons are memoised on them
  const handleJump = useCallback(() => engineRef.current?.jump(), [engineRef]);
  const handlePause = useCallback(() => engineRef.current?.pause("user"), [engineRef]);
  const handleBackflip = useCallback(() => engineRef.current?.backflip(), [engineRef]);
  const handleFrontflip = useCallback(() => engineRef.current?.frontflip(), [engineRef]);
  const handleSuperman = useCallback(() => engineRef.current?.superman(), [engineRef]);
  const handleNoHander = useCallback(() => engineRef.current?.noHander(), [engineRef]);
  const handleNextBiome = useCallback(() => engineRef.current?.forceNextBiome(), [engineRef]);

  // Sync skin to engine on mount, after hydration swaps in the saved skin, and on selection
  useEffect(() => {
    engineRef.current?.setSkin(getSkinById(selectedSkinId));
  }, [engineRef, selectedSkinId]);

  // Sync debug obstacle sequence to engine the same way (URL flag is read after hydration)
  useEffect(() => {
    engineRef.current?.setDebugObstacles(debugObstacles ? DEBUG_OBSTACLE_SEQUENCE : null, 700);
  }, [engineRef, debugObstacles]);

  // Straight into the next run (same as the pause menu's Restart); Home keeps the start screen reachable
  // engine.restart() clears an active IDDQD, so the next run is ranked again
  const handleRestart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.restart();
    engine.start();
  }, [engineRef]);

  const handleHome = useCallback(() => {
    engineRef.current?.restart();
  }, [engineRef]);

  // Leaving a run from the pause menu counts its progress: settle before the engine wipes the stats.
  // (Game over settles itself, so the game-over buttons above stay plain.)
  const { endRun } = missions;
  const handlePauseRestart = useCallback(() => {
    endRun();
    handleRestart();
  }, [endRun, handleRestart]);
  const handlePauseHome = useCallback(() => {
    endRun();
    handleHome();
  }, [endRun, handleHome]);

  useEngineInput(engineRef, canvasRef, { allowIdleStart: true, allowPause: true });

  // IDKFA cheat code — unlock all skins
  useCheatCode("IDKFA", unlockAllSkins);

  // IDDQD cheat code — guaranteed ambulance resurrection. Typed mid-run it unranks the current
  // run here; typed before a run, the engine reports the next run as unranked itself.
  const handleIddqd = useCallback(() => {
    engineRef.current?.activateIddqd();
    setRunTicket(null);
  }, [engineRef]);
  useCheatCode("IDDQD", handleIddqd);

  // Pause when tab is hidden or device is in portrait (mobile); a hidden tab leaves the pause menu up
  usePauseOnHidden(engineRef, { promoteToUserPause: true });

  return (
    <>
      <canvas
        ref={canvasRef}
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          width: "100vw",
          height: "100vh",
          display: "block",
          touchAction: "none",
        }}
      />

      {gameState === GameState.IDLE && (
        <StartScreen
          bestScore={bestScore}
          cheatUnlocked={cheatUnlocked}
          selectedSkinId={selectedSkinId}
          onSelectSkin={chooseSkin}
          onStart={handleJump}
        />
      )}

      {gameState === GameState.RUNNING && (
        <HUD
          stats={stats}
          trickFeedback={trickFeedback}
          musicMuted={musicMuted}
          sfxMuted={sfxMuted}
          onToggleMusic={toggleMusic}
          onToggleSfx={toggleSfx}
          vibrationOn={vibrationOn}
          onToggleVibration={toggleVibration}
          onPause={handlePause}
          onJump={handleJump}
          onBackflip={handleBackflip}
          onFrontflip={handleFrontflip}
          onSuperman={handleSuperman}
          onNoHander={handleNoHander}
        />
      )}

      <UnlockToast message={unlockToast} />
      <OnboardingHint message={hint} />
      <MissionToast message={missions.toast} />

      {userPaused && (
        <PauseMenu
          engineRef={engineRef}
          musicMuted={musicMuted}
          sfxMuted={sfxMuted}
          onToggleMusic={toggleMusic}
          onToggleSfx={toggleSfx}
          vibrationOn={vibrationOn}
          onToggleVibration={toggleVibration}
          onRestart={handlePauseRestart}
          onHome={handlePauseHome}
          missionSlots={<MissionSlots rows={missions.rows} variant="list" />}
        />
      )}

      {gameState === GameState.GAME_OVER && (
        <GameOverScreen
          score={finalScore}
          bestScore={bestScore}
          skin={getSkinById(selectedSkinId)}
          runStats={runStats}
          previousBest={previousBest}
          cheatUnlocked={cheatUnlocked}
          runTicket={runTicket}
          renderMissions={({ view, locked }) =>
            missions.result && (
              <MissionSlots
                rows={missions.result.rows}
                variant={view === "form" ? "oneLine" : "compact"}
                onSkip={missions.canSkip ? missions.skip : undefined}
                skipDisabled={locked}
              />
            )
          }
          onRestart={handleRestart}
          onHome={handleHome}
        />
      )}

      {process.env.NODE_ENV !== "production" && (
        <DebugControls
          debugObstacles={debugObstacles}
          onToggleDebugObstacles={toggleDebugObstacles}
          onNextBiome={handleNextBiome}
        />
      )}
    </>
  );
}
