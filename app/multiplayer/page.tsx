"use client";

/**
 * /multiplayer route: switches between lobby, race and results based on the
 * room phase reported by the multiplayer server (via useMultiplayerRoom).
 */
import { useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { OrientationGuard } from "@/components/OrientationGuard";
import { MultiplayerLobby } from "@/components/MultiplayerLobby";
import { MultiplayerGameCanvas } from "@/components/MultiplayerGameCanvas";
import { MultiplayerResults } from "@/components/MultiplayerResults";
import { MultiplayerBackdrop } from "@/components/MultiplayerBackdrop";
import { useSavedSkinState } from "@/hooks/useSavedSkinState";
import { useMultiplayerRoom } from "@/hooks/useMultiplayerRoom";
import { consumeInvite, useInviteRoomCode } from "@/hooks/useInviteRoomCode";

/** Multiplayer entry point; owns the room connection for the whole lobby → race → results loop. */
export default function MultiplayerPage() {
  const router = useRouter();
  const {
    connectionState,
    roomCode,
    players,
    phase,
    seed,
    localPlayerId,
    rankings,
    adapter,
    error,
    quickPlay,
    queue,
    createRoom,
    joinRoom,
    startQuickPlay,
    cancelQuickPlay,
    setReady,
    playAgain,
    disconnect,
  } = useMultiplayerRoom();
  const [skinState] = useSavedSkinState();
  const invitedCode = useInviteRoomCode();

  // The invite is single-use: once any room is joined or created, drop it from the address bar
  useEffect(() => {
    if (roomCode) consumeInvite();
  }, [roomCode]);

  const handleLeave = useCallback(() => {
    disconnect();
    router.push("/");
  }, [disconnect, router]);

  return (
    <OrientationGuard>
      {/* Game scene behind lobby/results; the race screen draws its own */}
      {(phase === "lobby" || phase === "finished") && (
        <MultiplayerBackdrop skinId={skinState.selectedSkinId} />
      )}

      {/* Lobby phase */}
      {phase === "lobby" && (
        <MultiplayerLobby
          roomCode={roomCode}
          initialJoinCode={invitedCode ?? undefined}
          localPlayerId={localPlayerId}
          players={players}
          error={error}
          connecting={connectionState !== "disconnected" && !roomCode}
          quickPlay={quickPlay}
          queue={queue}
          onQuickPlay={startQuickPlay}
          onCancelQuickPlay={cancelQuickPlay}
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
          onReady={setReady}
          onLeave={handleLeave}
        />
      )}

      {/* Racing phase (includes countdown) */}
      {(phase === "countdown" || phase === "racing") && adapter && (
        <MultiplayerGameCanvas
          seed={seed}
          raceStarted={phase === "racing"}
          players={players}
          localPlayerId={localPlayerId}
          adapter={adapter}
          onLeave={handleLeave}
        />
      )}

      {/* Results phase */}
      {phase === "finished" && (
        <MultiplayerResults
          rankings={rankings}
          localPlayerId={localPlayerId}
          onPlayAgain={playAgain}
          onLeave={handleLeave}
        />
      )}
    </OrientationGuard>
  );
}
