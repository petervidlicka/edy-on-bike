#!/usr/bin/env python3
"""Generate candidate takes of the game's biome music with the ElevenLabs Music API, then install
chosen takes into `public/`.

Each entry in `TRACKS` is one candidate: a prompt, a length, and the game file it installs to
(`public/music.mp3` for the default suburban track, `public/music-<biome>.mp3` for the others).
Several candidates exist per biome so different directions can be compared by ear. Generating
writes `scripts/audio_sources/elevenlabs_music/<track>/take_NN.mp3` (git-ignored), never the
game's file, so the owner can listen and pick first. `--install <track> <take>` copies that take
to its target. The game's `MusicPlayer` loops a track and crossfades between biomes, so takes
need no seamless loop point.

Prompt rule: describe style, instruments, tempo and mood only. Never name an artist, band, song,
film, game or any other existing work, and never write "in the style of X". The point of
generating music is clean rights; `--check` rejects a few obvious offenders but cannot catch
them all, so read prompts before spending credits.

Uses only the Python standard library. The API key comes from the ELEVENLABS_API_KEY environment
variable (run through `scripts/with_keys.sh`) and is never written to disk.

API reference checked 2026-12-02: https://elevenlabs.io/docs/api-reference/music/compose
(`POST /v1/music`, `music_length_ms` 3000..600000, `model_id` music_v1 | music_v2 | music_v2_5,
`output_format` mp3_44100_128 among others). The default model stays `music_v1`, which the
sibling project proved works; try `--model music_v2_5` to compare.

Examples:
    generate_music.py --list                        # the candidates, target files and prompts
    generate_music.py --check                       # validate the table, send nothing
    generate_music.py --dry-run tokyo_a             # show the request, send nothing
    with_keys.sh python3 scripts/audio/generate_music.py tokyo_a tokyo_b
    generate_music.py --install tokyo_a 1           # take 1 becomes public/music-tokyo.mp3
"""
from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import shutil
import sys
from pathlib import Path
from typing import Dict, List

REPO = Path(__file__).resolve().parents[2]
PUBLIC_DIR = REPO / "public"
TAKES_DIR = REPO / "scripts" / "audio_sources" / "elevenlabs_music"
OUTPUT_FORMAT = "mp3_44100_128"
DEFAULT_MODEL = "music_v1"
MIN_SECONDS, MAX_SECONDS = 3, 600  # the API's music_length_ms range, in seconds
TRACK_ID = re.compile(r"^[a-z][a-z0-9_]*$")

# Shared by every prompt: what the music is for and what it must avoid. Loop-friendliness matters
# because tracks run for minutes under gameplay and crossfade into the next biome's track.
STYLE = (
    "Instrumental only, no vocals. Looping background music for a cheerful, cartoonish, "
    "family-friendly endless bike game. Upbeat and playful. Consistent energy from start to "
    "finish: no long intro, no big drop, no breakdown, no fade-out ending, so it loops and "
    "crossfades cleanly."
)

# Per biome: the game file it installs to, a shared "reference style" (the place to describe what
# the current track sounds like, so both candidates aim at the same genre, tempo, mood and
# instrumentation) and two candidate prompts. Style, instruments, tempo and mood only; no names of
# existing works or artists, and no request to copy a specific melody or recording.
# REFERENCE_STYLE is empty until the owner describes the current tracks; when filled it is added
# to every candidate of that biome, between the candidate prompt and the shared STYLE.
BIOMES: Dict[str, Dict[str, object]] = {
    # Suburban: grey-blue morning sky, quiet streets, the default track.
    "suburban": {
        "target": "music.mp3",
        "reference_style": "",
        "candidates": {
            "a": "Sunny feel-good indie pop: bouncy acoustic guitar, handclaps, friendly bass, "
            "glockenspiel hooks, light drums. About 120 BPM, G major.",
            "b": "Playful retro chiptune-meets-funk: bright square-wave lead, bubbly synth bass, "
            "snappy drums, small arpeggio runs. About 128 BPM, C major.",
        },
    },
    # Dubai: glass towers, palms, desert heat, blue sky.
    "dubai": {
        "target": "music-dubai.mp3",
        "reference_style": "",
        "candidates": {
            "a": "Sunny Arabian-flavoured dance pop: oud and darbuka percussion, four-on-the-floor "
            "kick, shimmering synth plucks, bright flute-like lead. About 118 BPM, D harmonic minor.",
            "b": "Modern luxury tropical house: warm marimba and steel-drum melody, rolling bass, "
            "finger snaps, hand percussion, airy pads. About 112 BPM, A minor.",
        },
    },
    # Snowy Austria: alpine range, snow, timber chalets.
    "austria": {
        "target": "music-austria.mp3",
        "reference_style": "",
        "candidates": {
            "a": "Cosy alpine folk polka: accordion and clarinet, tuba oom-pah bass, light snare, "
            "sleigh bells, zither sparkles. About 126 BPM, C major.",
            "b": "Modern mountain folk-pop: stomping kick and claps, banjo and acoustic guitar, "
            "whistled melody, accordion fills, driving upright bass. About 122 BPM, E major.",
        },
    },
    # Night Tokyo: rainy neon street, indigo sky, warm windows.
    "tokyo": {
        "target": "music-tokyo.mp3",
        "reference_style": "",
        "candidates": {
            "a": "Neon-lit night-city synth-pop: glittering arpeggiated synths, punchy electronic "
            "drums, funky synth bass, bell and koto-like plucks. Upbeat and a little dreamy. "
            "About 124 BPM, F-sharp minor.",
            "b": "Playful future-funk with pentatonic flavour: shamisen and koto plucks over a tight "
            "disco-style beat, warm electric piano, taiko accents, bubbly synth bass. "
            "About 118 BPM, A minor.",
        },
    },
}

LENGTH_SECONDS = 150

# Flat table of candidates the CLI works with: "<biome>_<letter>" -> target, seconds, prompt.
TRACKS: Dict[str, Dict[str, object]] = {}
for _biome, _spec in BIOMES.items():
    for _letter, _prompt in _spec["candidates"].items():  # type: ignore[attr-defined]
        _ref = str(_spec["reference_style"]).strip()
        TRACKS[f"{_biome}_{_letter}"] = {
            "target": _spec["target"],
            "seconds": LENGTH_SECONDS,
            "prompt": f"{_prompt} {_ref}".strip(),
        }

# Words that suggest a prompt names existing work ("in the style of ..."). Only a safety net.
RISKY_PHRASES = ("in the style of", "style of ", "sounds like", "like the music from", "reminiscent of")


def target_path(track: str) -> Path:
    """Returns the game file under `public/` that `track` installs to."""
    return PUBLIC_DIR / str(TRACKS[track]["target"])


def full_prompt(track: str) -> str:
    """The track's own prompt first, so it carries the most weight, then the shared style."""
    return f"{TRACKS[track]['prompt']} {STYLE}"


def check_tracks() -> List[str]:
    """Validates the TRACKS table without sending anything.

    Why: a typo in a target path or a prompt naming an existing work should surface before credits
    are spent. Returns the list of problems (empty when the table is fine).
    """
    problems: List[str] = []
    for name, spec in TRACKS.items():
        if not TRACK_ID.match(name):
            problems.append(f"{name}: ids are lower case letters, digits and _")
        prompt = str(spec.get("prompt", "")).strip()
        if not prompt:
            problems.append(f"{name}: empty prompt")
        lowered = prompt.lower()
        for phrase in RISKY_PHRASES:
            if phrase in lowered:
                problems.append(f"{name}: prompt contains {phrase!r}; describe style only, name no existing works")
        seconds = spec.get("seconds")
        if isinstance(seconds, bool) or not isinstance(seconds, int) or not MIN_SECONDS <= seconds <= MAX_SECONDS:
            problems.append(f"{name}: 'seconds' must be a whole number from {MIN_SECONDS} to {MAX_SECONDS}")
        target = spec.get("target")
        if not isinstance(target, str) or not target.endswith(".mp3"):
            problems.append(f"{name}: 'target' must be an .mp3 file name")
        else:
            resolved = target_path(name).resolve()
            try:
                resolved.relative_to(PUBLIC_DIR.resolve())
            except ValueError:
                problems.append(f"{name}: target {target} is outside public/")
    if not STYLE.strip():
        problems.append("STYLE is empty")
    return problems


def request_body(track: str, model: str) -> Dict[str, object]:
    """The Music API body for one take of `track`."""
    spec = TRACKS[track]
    return {
        "prompt": full_prompt(track),
        "music_length_ms": int(spec["seconds"]) * 1000,  # type: ignore[call-overload]
        "model_id": model,
        "force_instrumental": True,
    }


def generate(track: str, api_key: str, model: str) -> Path:
    """Asks the Music API for one take of `track` and saves it as the next take number.

    @param track  A key of TRACKS.
    @param api_key  The ElevenLabs key, from the environment.
    @returns  The saved MP3's path.
    """
    body = json.dumps(request_body(track, model))
    conn = http.client.HTTPSConnection("api.elevenlabs.io", timeout=600)
    try:
        conn.request(
            "POST", f"/v1/music?output_format={OUTPUT_FORMAT}", body,
            {"xi-api-key": api_key, "Content-Type": "application/json"},
        )
        resp = conn.getresponse()
        data = resp.read()
    except (OSError, http.client.HTTPException) as error:
        raise RuntimeError(f"{track}: network error: {error}") from None
    finally:
        conn.close()
    if resp.status != 200:
        raise RuntimeError(f"{track}: HTTP {resp.status}: {data[:400].decode(errors='replace')}")
    if not data:
        raise RuntimeError(f"{track}: the API sent no audio")
    folder = TAKES_DIR / track
    folder.mkdir(parents=True, exist_ok=True)
    n = len([f for f in folder.glob("take_*.mp3") if f.stem[5:].isdecimal()]) + 1
    out = folder / f"take_{n:02d}.mp3"
    out.write_bytes(data)
    return out


def install(track: str, take: str) -> None:
    """Copies a chosen take over the music file the game plays.

    @param track  A key of TRACKS.
    @param take  A take number (1, 2 ...).
    """
    if track not in TRACKS:
        sys.exit(f"unknown track {track}; choose one of: {', '.join(TRACKS)}")
    if not take.isdecimal():
        sys.exit(f"take must be a number, got {take!r}")
    src = TAKES_DIR / track / f"take_{int(take):02d}.mp3"
    if not src.exists():
        sys.exit(f"no such take: {src.relative_to(REPO)} (generate takes first, or check the number)")
    dest = target_path(track)
    shutil.copyfile(src, dest)
    print(f"{src.name} of {track} -> {dest.relative_to(REPO)}")
    print("Listen in the game, then commit the file. Record the source in the release notes: "
          "generated with ElevenLabs Music (see scripts/audio/README.md).")


def main() -> None:
    """Command line: list, check, generate or install takes."""
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("tracks", nargs="*", help="candidates to generate a take of")
    ap.add_argument("--list", action="store_true", help="print the candidates, targets and prompts")
    ap.add_argument("--check", action="store_true", help="validate the table and stop; sends nothing")
    ap.add_argument("--dry-run", action="store_true", help="print the requests that would be sent, send nothing")
    ap.add_argument("--model", default=DEFAULT_MODEL, help=f"music model id (default {DEFAULT_MODEL})")
    ap.add_argument("--install", nargs=2, metavar=("TRACK", "TAKE"), help="copy a take to the game file")
    args = ap.parse_args()

    if args.check:
        problems = check_tracks()
        if problems:
            print("Problems in TRACKS:\n" + "\n".join(problems), file=sys.stderr)
            sys.exit(2)
        print(f"{len(TRACKS)} music candidates OK")
        return
    if args.list:
        for name, spec in TRACKS.items():
            print(f"{name} -> public/{spec['target']} ({spec['seconds']} s): {spec['prompt']}")
        return
    if args.install:
        install(args.install[0], args.install[1])
        return
    unknown = [t for t in args.tracks if t not in TRACKS]
    if unknown or not args.tracks:
        sys.exit(f"{'unknown: ' + ', '.join(unknown) + '; ' if unknown else ''}name one or more of: {', '.join(TRACKS)}")
    if args.dry_run:
        for track in args.tracks:
            print(f"{track}: POST /v1/music?output_format={OUTPUT_FORMAT}")
            print(json.dumps(request_body(track, args.model), indent=2))
        return
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key:
        sys.exit("ELEVENLABS_API_KEY is not set: run through scripts/with_keys.sh")
    failed = 0
    for track in args.tracks:
        print(f"{track}: generating ...", flush=True)
        try:
            print(f"  -> {generate(track, key, args.model).relative_to(REPO)}", flush=True)
        except RuntimeError as error:
            failed += 1
            print(f"  failed: {error}", file=sys.stderr)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
