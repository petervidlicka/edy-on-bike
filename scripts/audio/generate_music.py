#!/usr/bin/env python3
"""Generate candidate takes of the game's biome music with the ElevenLabs Music API, then install
chosen takes into `public/`.

Each entry in `TRACKS` is one candidate: a prompt, a length, and the game file it installs to
(`public/music.mp3` for the default suburban track, `public/music-<biome>.mp3` for the others).
Generating writes `scripts/audio_sources/elevenlabs_music/<track>/take_NN.mp3` (git-ignored) plus a
`take_NN.json` sidecar recording what the take was made from (prompt, model, format, length),
never the game's file, so the owner can listen and pick first. `--install <track> <take>` shows the
sidecar, refuses a take made from a different prompt or length than the current table (`--allow-stale`
overrides), level-matches it with ffmpeg and writes it to the target.

The prompts were supplied by the owner, from an analysis of the existing tracks' style (genre,
tempo, key, mood, instrumentation). They describe a style; the model invents the melody. Prompt
rule: describe style, instruments, tempo and mood only. Never name an artist, band, song, film, game
or any other existing work, never write "in the style of X", and never ask for a copy of a specific
melody or recording. `--check` rejects a few obvious offenders but cannot catch them all, so read
prompts before spending credits.

Loudness: the game plays every track at one fixed gain, so installed tracks must have the same
loudness. With ffmpeg, `--install` normalises to -14 LUFS integrated with a -1.5 dBTP true-peak
ceiling (two-pass loudnorm) and encodes 128 kbps stereo 44.1 kHz MP3. Without ffmpeg the take is
copied as-is and a warning says the track is not level-matched.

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
    with_keys.sh python3 scripts/audio/generate_music.py suburban_a --takes 3 --yes
    generate_music.py --install tokyo_a 1           # take 1 becomes public/music-tokyo.mp3
"""
from __future__ import annotations

import argparse
import http.client
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional

REPO = Path(__file__).resolve().parents[2]
PUBLIC_DIR = REPO / "public"
TAKES_DIR = REPO / "scripts" / "audio_sources" / "elevenlabs_music"
OUTPUT_FORMAT = "mp3_44100_128"
DEFAULT_MODEL = "music_v1"
MIN_SECONDS, MAX_SECONDS = 3, 600  # the API's music_length_ms range, in seconds
MIN_AUDIO_BYTES = 4096
TRACK_ID = re.compile(r"^[a-z][a-z0-9_]*\Z")
GAME_DIR = REPO / "game"
# Where the game declares which file a biome plays: `musicTrack: "..."` in its environment file and,
# for the default suburban track, `const DEFAULT_TRACK = "..."` in MusicTypes.ts (or MusicPlayer.ts).
MUSIC_TRACK_LINE = re.compile(r'^\s*musicTrack:\s*"([^"]+)"')
DEFAULT_TRACK_LINE = re.compile(r'^\s*(?:export\s+)?const DEFAULT_TRACK\s*=\s*"([^"]+)"')
FATAL_STATUSES = {401, 402, 403}  # bad key or quota: no later request can succeed
RATE_LIMIT_STATUS = 429  # retried with bounded backoff: a rejected request is not billed
SERVER_ERROR_STATUSES = {500, 502, 503, 504}  # retried once at most: a retry may be billed twice
MAX_ATTEMPTS = 5
MAX_SERVER_RETRIES = 1
MAX_WAIT = 120.0  # seconds; caps a server's Retry-After
CONFIRM_ABOVE_REQUESTS = 2  # runs with more paid requests than this need --yes

# Each biome lasts 60 s (BIOME_DURATION_MS in game/environments/EnvironmentManager.ts) and a biome
# change restarts the incoming track from 0:00 (MusicPlayer.crossfadeTo); music also stops on a
# crash. So a track never plays much past a minute: 90 s leaves room for the arc and a looping
# safety margin without paying for, or shipping, 150 s nobody hears.
LENGTH_SECONDS = 90

# Loudness target for installed tracks (the game plays all tracks at one fixed gain).
TARGET_LUFS = -14.0
TRUE_PEAK_DB = -1.5
LOUDNESS_RANGE = 11.0

# The owner's prompts already ask for "purely instrumental", "loopable" and "no vocals" and describe
# their own arc, so the shared suffix adds only a guard against spoken words and nothing that could
# conflict. `force_instrumental` is also set in the request.
STYLE = "Instrumental only, no vocals, no spoken words."

# Optional additions the owner suggested, appended to a biome's base prompt for its "b" candidate.
DUBAI_TWIST = "with subtle Middle Eastern Phrygian melodic turns and crisp synthesized darbuka percussion accents"
SHARED_THREAD = "subtle modern 16-bit arcade synth lead textures and punchy electronic drums"

# Extra flavour for the "c" Austria candidate: a more traditional apres-ski mountain-hut feel.
AUSTRIA_FOLK = (
    "Give it an après-ski Alpine mountain-hut party flavour: a bright, lively diatonic button accordion "
    "carries a catchy folk-style hook over the beat, with bouncy oom-pah off-beat accents, hammered "
    "dulcimer and zither plucks and cowbell hits, like traditional Austrian folk music fused with the "
    "driving electronic groove. The accordion hook may brighten to the relative major in the chorus."
)

SUBURBAN_PROMPT = (
    "Upbeat retro arcade electro-funk and chiptune synth-pop, 108 BPM, C major, purely instrumental. "
    "Playful, sunny, breezy daytime bike ride energy. Tight punchy electronic drums with crisp snare "
    "and bouncy 16th-note hi-hats, rubbery slap-style synth bassline with playful slides, catchy "
    "staccato 8-bit/16-bit square-wave and sawtooth lead melodies, warm retro synth chord stabs, and "
    "shimmering chiptune arpeggios. Opens with a quick 2-bar chord hook and locks into the full upbeat "
    "groove within 4 seconds, lifting into a soaring, joyful, nostalgic melodic B-section around 35 "
    "seconds. Clean, warm, modern arcade mix, seamless loopable feel, no vocals."
)
DUBAI_PROMPT = (
    "Funky chiptune electro-funk and swaggering arcade glitch-hop, 100 BPM, A mixolydian, purely "
    "instrumental. Confident, flashy, sun-baked luxury street energy. Heavy swung electronic drums with "
    "punchy kick, crisp claps, and playful stutter fills; growly filter-swept synth bass with pitch "
    "bends; expressive 16-bit pulse-wave lead synth with cheeky slides and bluesy phrasing; choppy "
    "retro synth-brass stabs and arcade blips. Enters directly into the bouncy bass and drum groove "
    "within 3 seconds and keeps high momentum throughout with an energetic synth-brass chorus around "
    "30 seconds. Punchy warm mix, loopable, no vocals."
)
AUSTRIA_PROMPT = (
    "Driving melodic techno and crisp winter progressive electro-house, 128 BPM, C minor, purely "
    "instrumental. Exhilarating, crisp alpine downhill speed through falling snow. Punchy "
    "four-on-the-floor kick, crisp off-beat hi-hats, deep sidechained 16th-note rolling analog synth "
    "bass, sparkling crystalline arpeggiated bell plucks, and big soaring detuned analog synth-brass "
    "chord swells. Full driving beat and icy arpeggios establish within 4 seconds, surging into an "
    "epic, sweeping melodic synth-brass chorus around 25 seconds with bright reverberant bell accents. "
    "Clean, wide, energetic mix matched to arcade loudness, loopable, no vocals."
)
TOKYO_PROMPT = (
    "High-energy neon Tokyo tech-house and arcade bass-house, 128 BPM, C# minor, purely instrumental. "
    "Slick, kinetic, rainy midnight street-drift rush. Punchy club four-on-the-floor kick, sharp claps, "
    "shuffling 16th-note hi-hats, deep bouncy resonant rolling sub-bassline, and a hyper-catchy "
    "staccato metallic cowbell and synth-bell melody with subtle Japanese pentatonic plucks and glossy "
    "neon synth stabs. Drops into the driving bassline and bell hook within 4 seconds, building with "
    "tight filter sweeps into an explosive high-energy peak around 30 seconds. Modern club-polished "
    "mix, crisp highs, tight sub-bass, loopable, no vocals."
)

# Per biome: the game file it installs to and its candidates ("a" is the owner's prompt as written;
# "b" appends one of the owner's optional additions). Suburbs has one candidate: take several of it.
BIOMES: Dict[str, Dict[str, object]] = {
    "suburban": {
        "target": "music.mp3",
        "candidates": {"a": SUBURBAN_PROMPT},
    },
    "dubai": {
        "target": "music-dubai.mp3",
        "candidates": {
            "a": DUBAI_PROMPT,
            "b": f"{DUBAI_PROMPT} Overall, {DUBAI_TWIST}.",
        },
    },
    "austria": {
        "target": "music-austria.mp3",
        "candidates": {
            "a": AUSTRIA_PROMPT,
            "b": f"{AUSTRIA_PROMPT} Include {SHARED_THREAD}.",
            "c": f"{AUSTRIA_PROMPT} Include {SHARED_THREAD}. {AUSTRIA_FOLK}",
        },
    },
    "tokyo": {
        "target": "music-tokyo.mp3",
        "candidates": {
            "a": TOKYO_PROMPT,
            "b": f"{TOKYO_PROMPT} Include {SHARED_THREAD}.",
        },
    },
}

# Flat table of candidates the CLI works with: "<biome>_<letter>" -> target, seconds, prompt.
TRACKS: Dict[str, Dict[str, object]] = {}
for _biome, _spec in BIOMES.items():
    for _letter, _prompt in _spec["candidates"].items():  # type: ignore[attr-defined]
        TRACKS[f"{_biome}_{_letter}"] = {
            "target": _spec["target"],
            "seconds": LENGTH_SECONDS,
            "prompt": _prompt,
        }

# Words that suggest a prompt names existing work ("in the style of ..."). Only a safety net.
RISKY_PHRASES = ("in the style of", "style of ", "sounds like", "like the music from", "reminiscent of")


class FatalApiError(RuntimeError):
    """An API error no further request can get past (bad key, no quota): stops the whole run."""


class PreSendError(RuntimeError):
    """A failure while connecting (DNS, refused, TLS, connect timeout): the request never left, nothing was billed."""


class PostSendError(RuntimeError):
    """A failure after the request was sent (timeout, reset, short read): the server may have billed it."""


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


def game_mismatches(track: str) -> List[str]:
    """Where the game still loads a different file than `track` installs to.

    Reads the biome's environment file (and `DEFAULT_TRACK` in MusicPlayer.ts for suburban) and
    returns one message per declaration whose path is not the install target, naming the exact file
    and line to change and the old file to delete afterwards. Game code is never edited here.
    """
    biome = track.split("_")[0]
    wanted = "/" + str(TRACKS[track]["target"])
    sources = [(GAME_DIR / "environments" / f"{biome}.ts", MUSIC_TRACK_LINE, 'musicTrack: "{}"')]
    if biome == "suburban":
        sources.append((GAME_DIR / "MusicTypes.ts", DEFAULT_TRACK_LINE, 'export const DEFAULT_TRACK = "{}"'))
        sources.append((GAME_DIR / "MusicPlayer.ts", DEFAULT_TRACK_LINE, 'const DEFAULT_TRACK = "{}"'))
    messages: List[str] = []
    for path, pattern, template in sources:
        try:
            lines = path.read_text(encoding="utf-8").splitlines()
        except OSError:
            continue
        for number, text in enumerate(lines, 1):
            match = pattern.match(text)
            if not match:
                continue
            if match.group(1) != wanted:
                message = (f'{path.relative_to(REPO)}:{number} loads "{match.group(1)}" but public/{TRACKS[track]["target"]} '
                           f"is what this tool installs: change it to {template.format(wanted)}")
                old = PUBLIC_DIR / match.group(1).lstrip("/")
                if old.is_file() and old.name != TRACKS[track]["target"]:
                    message += f", then delete public/{old.name} once nothing references it"
                messages.append(message)
            break
    return messages


def request_body(track: str, model: str) -> Dict[str, object]:
    """The Music API body for one take of `track`."""
    spec = TRACKS[track]
    return {
        "prompt": full_prompt(track),
        "music_length_ms": int(spec["seconds"]) * 1000,  # type: ignore[call-overload]
        "model_id": model,
        "force_instrumental": True,
    }


def looks_like_audio(data: bytes) -> bool:
    """Whether bytes look like a real MP3: not tiny, and starting with an ID3 tag or an MP3 frame sync."""
    if len(data) < MIN_AUDIO_BYTES:
        return False
    return data[:3] == b"ID3" or (data[0] == 0xFF and (data[1] & 0xE0) == 0xE0)


def write_atomic(path: Path, data: bytes) -> None:
    """Write via a temporary file and rename, so an interrupted run never leaves half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    try:
        tmp.write_bytes(data)
        tmp.replace(path)
    except BaseException:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def next_take_number(folder: Path) -> int:
    """Highest existing take number plus one, so deleting an old take never makes a new one overwrite another."""
    numbers = [int(f.stem[5:]) for f in folder.glob("take_*.mp3") if f.stem[5:].isascii() and f.stem[5:].isdecimal()]
    return max(numbers, default=0) + 1


def post_once(body: str, api_key: str):  # type: ignore[no-untyped-def]
    """Send one request. Returns (status, body bytes, Retry-After header).

    Connecting (including TLS) and sending are separated so the caller knows whether the server
    could have started paid work: PreSendError before, PostSendError after.
    """
    conn = http.client.HTTPSConnection("api.elevenlabs.io", timeout=600)
    try:
        try:
            conn.connect()
        except OSError as error:
            raise PreSendError(str(error)) from None
        try:
            conn.request("POST", f"/v1/music?output_format={OUTPUT_FORMAT}", body,
                         {"xi-api-key": api_key, "Content-Type": "application/json"})
            resp = conn.getresponse()
            data = resp.read()
            return resp.status, data, resp.getheader("Retry-After", "") or ""
        except (OSError, http.client.HTTPException) as error:
            raise PostSendError(str(error) or type(error).__name__) from None
    finally:
        conn.close()


def generate(track: str, api_key: str, model: str) -> Path:
    """Asks the Music API for one take of `track` and saves it as the next take number.

    Also writes a `take_NN.json` sidecar with what the take was made from. Rate limits (429) and
    errors before the request was sent are retried with bounded backoff. A 5xx, or a failure after
    the request was sent, is retried once at most and says so, since a retry may be billed twice.

    @param track  A key of TRACKS.
    @param api_key  The ElevenLabs key, from the environment.
    @returns  The saved MP3's path.
    @raises FatalApiError  On 401/402/403, which no retry can fix.
    """
    request = request_body(track, model)
    body = json.dumps(request)
    attempt, unsafe_retries = 0, 0
    while True:
        attempt += 1
        note = ""
        try:
            status, data, retry_after = post_once(body, api_key)
        except PreSendError as error:
            if attempt >= MAX_ATTEMPTS:
                raise RuntimeError(f"{track}: network error: {error}") from None
            wait = 2.0 ** attempt
        except PostSendError as error:
            if unsafe_retries >= MAX_SERVER_RETRIES:
                raise RuntimeError(f"{track}: network error after the request was sent (it may have been billed): "
                                   f"{error}") from None
            unsafe_retries += 1
            wait = 2.0 ** attempt
            note = " (the request may have reached the server: a retry may be billed twice)"
        else:
            if status == 200:
                break
            message = f"{track}: HTTP {status}: {data[:400].decode(errors='replace')}"
            if status in FATAL_STATUSES:
                raise FatalApiError(message)
            if status == RATE_LIMIT_STATUS and attempt < MAX_ATTEMPTS:
                retry_stripped = retry_after.strip()
                wait = float(retry_stripped) if re.fullmatch(r"[0-9]+", retry_stripped) else 2.0 ** attempt
            elif status in SERVER_ERROR_STATUSES and unsafe_retries < MAX_SERVER_RETRIES:
                unsafe_retries += 1
                wait = 2.0 ** attempt
                note = " (a retry after a server error may be billed twice)"
            else:
                raise RuntimeError(message)
        wait = min(wait, MAX_WAIT)
        print(f"  retrying in {wait:.0f}s (attempt {attempt + 1}){note}", file=sys.stderr)
        time.sleep(wait)
    if not looks_like_audio(data):
        raise RuntimeError(f"{track}: the API reply is not an MP3 ({len(data)} bytes)")
    folder = TAKES_DIR / track
    out = folder / f"take_{next_take_number(folder):02d}.mp3"
    write_atomic(out, data)
    sidecar = {"prompt": request["prompt"], "model": model, "format": OUTPUT_FORMAT,
               "length_ms": request["music_length_ms"], "created": time.strftime("%Y-%m-%d %H:%M:%S")}
    write_atomic(out.with_suffix(".json"), json.dumps(sidecar, indent=1).encode())
    return out


def ffmpeg_arguments(ffmpeg: str, source: Path, dest: Path, measured: Optional[Dict[str, str]]) -> List[str]:
    """The ffmpeg argument list for one loudnorm pass.

    With `measured` None this is the measuring pass (analysis printed as JSON on stderr, no output
    file). With measurements it is the second pass: linear normalisation to the target, encoded as
    128 kbps stereo 44.1 kHz MP3 (loudnorm resamples internally, so `-ar` is set on the output).
    """
    base = f"loudnorm=I={TARGET_LUFS:g}:TP={TRUE_PEAK_DB:g}:LRA={LOUDNESS_RANGE:g}"
    if measured is None:
        return [ffmpeg, "-hide_banner", "-nostats", "-i", str(source),
                "-af", f"{base}:print_format=json", "-f", "null", "-"]
    flt = (f"{base}:measured_I={measured['input_i']}:measured_TP={measured['input_tp']}"
           f":measured_LRA={measured['input_lra']}:measured_thresh={measured['input_thresh']}"
           f":offset={measured['target_offset']}:linear=true:print_format=summary")
    return [ffmpeg, "-y", "-hide_banner", "-nostats", "-i", str(source), "-af", flt,
            "-map", "0:a", "-map_metadata", "-1", "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", str(dest)]


def normalise(ffmpeg: str, source: Path, dest: Path) -> Optional[str]:
    """Level-match `source` into `dest` with two-pass loudnorm (-14 LUFS, -1.5 dBTP).

    @returns a one-line note when loudnorm fell back from linear to dynamic mode (still level-matched,
             but less exact), otherwise None.
    Raises RuntimeError when ffmpeg fails or reports no usable measurement; `dest` is then not left behind.
    """
    try:
        first = subprocess.run(ffmpeg_arguments(ffmpeg, source, dest, None), capture_output=True, timeout=600)
        first_err = first.stderr.decode(errors="replace")
        blocks = re.findall(r"\{[^{}]*\}", first_err)
        if first.returncode != 0 or not blocks:
            raise RuntimeError(f"ffmpeg analysis failed: {first_err.strip()[-300:]}")
        measured = json.loads(blocks[-1])
        if not isinstance(measured, dict):
            raise RuntimeError("ffmpeg could not measure the loudness (unexpected loudnorm output)")
        for key in ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset"):
            raw = measured.get(key)
            try:
                val = float(raw)  # type: ignore[arg-type]
            except (TypeError, ValueError):
                val = math.nan
            if not math.isfinite(val):
                raise RuntimeError("ffmpeg could not measure the loudness (silent or damaged take?)")
        second = subprocess.run(ffmpeg_arguments(ffmpeg, source, dest, measured), capture_output=True, timeout=600)
        second_err = second.stderr.decode(errors="replace")
        if second.returncode != 0 or not dest.is_file() or dest.stat().st_size == 0:
            raise RuntimeError(f"ffmpeg encoding failed: {second_err.strip()[-300:]}")
        kind = re.search(r"Normalization Type:\s*(\w+)", second_err)
        if kind and kind.group(1).lower() == "dynamic":
            return "loudnorm fell back from linear to dynamic mode for this take; the level is matched but less exactly"
        return None
    except (OSError, subprocess.TimeoutExpired, ValueError) as error:
        dest.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg failed: {error}") from None
    except RuntimeError:
        dest.unlink(missing_ok=True)
        raise


def install(track: str, take: str, allow_stale: bool) -> None:
    """Level-matches a chosen take and writes it over the music file the game plays, all or nothing.

    The sidecar written at generation is shown, and a take made from a different prompt or length
    than the current table is refused unless `allow_stale`. The result goes to a temp file next to
    the target and is renamed into place only when it succeeded.

    @param track  A key of TRACKS.
    @param take  A take number (1, 2 ...).
    """
    if track not in TRACKS:
        sys.exit(f"unknown track {track}; choose one of: {', '.join(TRACKS)}")
    if re.fullmatch(r"[0-9]+", take) is None:
        sys.exit(f"take must be a number, got {take!r}")
    src = TAKES_DIR / track / f"take_{int(take):02d}.mp3"
    if not src.exists():
        sys.exit(f"no such take: {src.relative_to(REPO)} (generate takes first, or check the number)")
    if not looks_like_audio(src.read_bytes()):
        sys.exit(f"{src.relative_to(REPO)} does not look like an MP3; generate it again")
    meta_path = src.with_suffix(".json")
    problems: List[str] = []
    if meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            meta = None
        if not isinstance(meta, dict):
            problems.append(f"its sidecar {meta_path.name} is unreadable or malformed, so what it was made from is unknown")
        else:
            length = meta.get("length_ms")
            seconds = f"{length // 1000} s" if isinstance(length, int) and not isinstance(length, bool) else "? s"
            print(f"{src.name} was made {meta.get('created', '?')} with model {meta.get('model', '?')}, "
                  f"{meta.get('format', '?')}, {seconds}")
            print(f"  prompt: {meta.get('prompt', '?')}")
            if meta.get("prompt") != full_prompt(track):
                problems.append("its prompt differs from the current prompt in the table")
            if length != int(TRACKS[track]["seconds"]) * 1000:  # type: ignore[call-overload]
                problems.append("its length differs from the current length")
    else:
        problems.append("it has no sidecar, so what it was made from is unknown")
    if problems and not allow_stale:
        sys.exit(f"refusing to install {src.name}: {'; '.join(problems)}. "
                 "Generate a new take, or pass --allow-stale to install it anyway.")
    dest = target_path(track)
    tmp = dest.with_name(dest.name + ".tmp")
    note: Optional[str] = None
    ffmpeg = shutil.which("ffmpeg")
    try:
        if ffmpeg:
            note = normalise(ffmpeg, src, tmp)
            how = f"normalised to {TARGET_LUFS:g} LUFS, {TRUE_PEAK_DB:g} dBTP, 128 kbps stereo 44.1 kHz"
        else:
            shutil.copyfile(src, tmp)
            how = "copied as generated"
        tmp.replace(dest)
    except (RuntimeError, OSError) as error:
        tmp.unlink(missing_ok=True)
        sys.exit(f"install failed, {dest.relative_to(REPO)} is unchanged: {error}")
    except BaseException:
        tmp.unlink(missing_ok=True)  # Ctrl-C during normalisation: leave no half-written file
        raise
    print(f"{src.name} of {track} -> {dest.relative_to(REPO)} ({how})")
    if note:
        print(f"note: {note}")
    if not ffmpeg:
        print("WARNING: ffmpeg not found, so this track is NOT level-matched with the others (the game plays "
              "every track at one gain). Run `brew install ffmpeg` and install the take again.", file=sys.stderr)
    mismatches = game_mismatches(track)
    if mismatches:
        print("\n" + "!" * 72, file=sys.stderr)
        print("NOTE: the game will NOT play this file yet, so listening in the game still plays the old track.",
              file=sys.stderr)
        for message in mismatches:
            print(f"  {message}", file=sys.stderr)
        print("(Game code is not changed by this tool.)", file=sys.stderr)
        print("!" * 72 + "\n", file=sys.stderr)
    print("Listen in the game, then commit the file. Record the source in the commit message: "
          "generated with ElevenLabs Music (see scripts/audio/README.md).")


def main() -> None:
    """Command line: list, check, generate or install takes."""
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("tracks", nargs="*", help="candidates to generate a take of")
    ap.add_argument("--list", action="store_true", help="print the candidates, targets and prompts")
    ap.add_argument("--check", action="store_true", help="validate the table and stop; sends nothing")
    ap.add_argument("--dry-run", action="store_true", help="print the requests that would be sent, send nothing")
    ap.add_argument("--takes", type=int, default=1, help="takes to make of each named candidate (default 1)")
    ap.add_argument("--yes", action="store_true",
                    help=f"confirm a run of more than {CONFIRM_ABOVE_REQUESTS} paid requests")
    ap.add_argument("--model", default=None, help=f"music model id (default {DEFAULT_MODEL})")
    ap.add_argument("--install", nargs=2, metavar=("TRACK", "TAKE"), help="level-match a take and write it to the game file")
    ap.add_argument("--allow-stale", action="store_true", help="with --install: accept a take made from another prompt or length")
    args = ap.parse_args()
    if args.takes < 1:
        ap.error("--takes must be 1 or more")
    if args.install and (args.tracks or args.dry_run or args.model or args.check or args.list
                         or args.yes or args.takes != 1):
        ap.error("--install takes only a track and a take (and --allow-stale)")
    if args.allow_stale and not args.install:
        ap.error("--allow-stale only applies to --install")
    model = args.model or DEFAULT_MODEL

    if args.check:
        problems = check_tracks()
        if problems:
            print("Problems in TRACKS:\n" + "\n".join(problems), file=sys.stderr)
            sys.exit(2)
        print(f"{len(TRACKS)} music candidates OK")
        for biome in BIOMES:
            for message in game_mismatches(f"{biome}_a"):
                print(f"info: {message}")
        return
    if args.list:
        for name, spec in TRACKS.items():
            print(f"{name} -> public/{spec['target']} ({spec['seconds']} s): {spec['prompt']}")
        print(f"Shared suffix: {STYLE}")
        for biome in BIOMES:
            for message in game_mismatches(f"{biome}_a"):
                print(f"info: {message}")
        return
    if args.install:
        install(args.install[0], args.install[1], args.allow_stale)
        return
    unknown = [t for t in args.tracks if t not in TRACKS]
    if unknown or not args.tracks:
        sys.exit(f"{'unknown: ' + ', '.join(unknown) + '; ' if unknown else ''}name one or more of: {', '.join(TRACKS)}")
    duplicates = sorted({t for t in args.tracks if args.tracks.count(t) > 1})
    if duplicates:
        sys.exit(f"{', '.join(duplicates)} named more than once; use --takes N to make several takes of one candidate")
    requests = len(args.tracks) * args.takes
    seconds = sum(int(TRACKS[t]["seconds"]) for t in args.tracks) * args.takes  # type: ignore[call-overload]
    print(f"{requests} paid request(s), {seconds} s of music in total "
          "(no credit estimate: music pricing is not known to this script)")
    if args.dry_run:
        for track in args.tracks:
            print(f"{track}: {args.takes}x POST /v1/music?output_format={OUTPUT_FORMAT}")
            print(json.dumps(request_body(track, model), indent=2))
        return
    if requests > CONFIRM_ABOVE_REQUESTS and not args.yes:
        sys.exit(f"{requests} paid requests is more than {CONFIRM_ABOVE_REQUESTS}; check with --dry-run, "
                 "then add --yes to go ahead (or name fewer candidates / take fewer takes)")
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key:
        sys.exit("ELEVENLABS_API_KEY is not set: run through scripts/with_keys.sh")
    failed = 0
    for track in args.tracks:
        for number in range(1, args.takes + 1):
            print(f"{track}: generating take {number} of {args.takes} ...", flush=True)
            try:
                print(f"  -> {generate(track, key, model).relative_to(REPO)}", flush=True)
            except FatalApiError as error:
                sys.exit(f"stopping the run, no later request could succeed: {error}")
            except RuntimeError as error:
                failed += 1
                print(f"  failed: {error}", file=sys.stderr)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
