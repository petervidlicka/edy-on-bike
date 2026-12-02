#!/usr/bin/env python3
"""Generate Edy's short voice clips with ElevenLabs, as candidate takes to listen to, then install
the chosen takes into `public/voice/`.

Edy is a kid, so every line is playful and excited, never in real distress (crashes are comic
"oof / ouch", not pain). `voice.json` next to this script lists each clip set from
`public/voice/README.md` (`crash`, `big-trick`, `biome-tokyo` ...): the lines to produce, how
many clips to install (`target`), how many takes to make per line and how long a take lasts. A
line has the words (`text`, spoken in speech mode) and a descriptive vocalisation (`prompt`, used
in sound-effects mode).

Two generation modes, because it is not yet known which sounds better for this character:
  sfx     the Sound Effects API with a descriptive prompt ("A kid whoops a big happy Yeehaa!"),
          good for wordless shouts, grunts and cheers. The prompt gets the active voice's
          `description` and the shared `style` appended.
  speech  ElevenLabs text-to-speech reading `text` with the active voice's `voice_id`, good for
          worded lines. Each voice's `voice_id` starts as a REPLACE_WITH_VOICE_ID placeholder:
          fill it from the ElevenLabs voice library (no ids are invented here).
A set's default mode is in voice.json; `--mode` overrides it for one run.

The chosen voice is `cool_older_kid`. `--audition` makes the same three `audition_lines` for every voice in
`voices` (kid voices of different ages) into `scripts/audio_sources/elevenlabs_voice/_audition/
<voice>/`, so the owner can listen and compare voices again, then set `voice` in voice.json.

Generating writes `scripts/audio_sources/elevenlabs_voice/<set>/<line>_take_NN.mp3` (git-ignored),
never the game's files. A manifest there remembers what each line's takes were made from, so lines
whose prompt/text, mode, voice, duration and settings haven't changed are skipped on the next run.
Making new takes moves the old ones into `<set>/previous/<time>/`, out of --install's reach.

Installing is all or nothing: picks are validated (and refused when voice.json changed since the
takes were made, unless `--allow-stale`) and post-processed first, and only then are files, CREDITS.md
and the manifest touched. It copies takes to `public/voice/<set>-<n>.mp3`, numbered after the clips
already there (`--replace` removes those first): `--install crash ouch/2,oof/1` puts line "ouch" take 2 and
line "oof" take 1 in. Each clip is post-processed with ffmpeg (mono, 64 kbps, leading and trailing
silence trimmed, loudness normalised, as public/voice/README.md describes); without ffmpeg the
API's MP3 is installed as-is and a warning names the missing step. Then the rows in
public/voice/CREDITS.md are added and manifest.json is rewritten by this script itself (same format
as scripts/voice-manifest.mjs, so no node is needed).

Generating needs set names or `--all` and prints the paid request count and estimated credits first;
a run estimated above 1,500 credits also needs `--yes`. A bad key, no credits or (speech) an unknown
voice id stops the whole run. Server errors, and network errors after the request was sent, are
retried once (a retry may be billed twice); redirects are never followed, so the key cannot be sent
to another host.

Uses only the Python standard library. The API key comes from the ELEVENLABS_API_KEY environment
variable (run through `scripts/with_keys.sh`) and is never written to disk or logged. Sound
effects cost about 40 credits per second generated; speech about one credit per character
(an estimate: --dry-run shows the totals first).

API references checked 2026-12-02:
  https://elevenlabs.io/docs/api-reference/text-to-speech/convert
    POST /v1/text-to-speech/{voice_id}?output_format=..., body text, model_id, voice_settings
    (stability, similarity_boost, style, speed, use_speaker_boost); mp3_44100_32/64/96/128 are
    listed output formats.
  https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert
    POST /v1/sound-generation?output_format=..., body text, duration_seconds 0.5..30,
    prompt_influence 0..1, loop, model_id eleven_text_to_sound_v2 | _v3.
  https://elevenlabs.io/docs/overview/models  (text-to-speech model ids; eleven_multilingual_v2
    is the documented default, eleven_v3 and eleven_flash_v2_5 also exist).
Not verified: the actual audio quality of either mode for a kid voice (hence --audition), the
speech credit cost, and whether voice-library voices need to be added to the account first.

Examples:
    generate_voice.py --check                       # validate voice.json, send nothing
    generate_voice.py --list                        # sets, lines, targets and installed clips
    generate_voice.py --audition --dry-run          # what the audition would send
    with_keys.sh python3 scripts/audio/generate_voice.py --audition
    generate_voice.py --dry-run crash               # what generating the crash set would send (no key needed)
    with_keys.sh python3 scripts/audio/generate_voice.py big-trick crash --mode speech
    generate_voice.py --install big-trick yeehaa/2,woohoo/1
"""
from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import math
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

REPO_DIR = Path(__file__).resolve().parents[2]
VOICE_FILE = Path(__file__).resolve().parent / "voice.json"
VOICE_DIR = REPO_DIR / "public" / "voice"
CREDITS_FILE = VOICE_DIR / "CREDITS.md"
MANIFEST_FILE_VOICE = VOICE_DIR / "manifest.json"  # the list of clips the game loads
TAKES_DIR = REPO_DIR / "scripts" / "audio_sources" / "elevenlabs_voice"
AUDITION_DIR = TAKES_DIR / "_audition"
MANIFEST_FILE = TAKES_DIR / "manifest.json"
API_HOST = "https://api.elevenlabs.io"

DEFAULT_FORMAT = "mp3_44100_128"  # post-processing shrinks it to 64 kbps; MP3 keeps the no-ffmpeg fallback valid
FORMAT = re.compile(r"^mp3_[0-9]+_[0-9]+\Z")
CREDITS_PER_SECOND = 40  # sound effects, as the sibling project measured; speech is per character
CREDITS_PER_CHAR = 1  # estimate, unverified
MIN_SECONDS, MAX_SECONDS = 0.5, 30.0  # the API's limits on duration_seconds
MAX_PROMPT = 450  # the sound-effects text limit, in characters, voice and style included
MAX_SPEECH_TEXT = 200  # a clip is a second long; anything longer is a mistake
DEFAULT_INFLUENCE = 0.5
MODES = ("sfx", "speech")
PLACEHOLDER_PREFIX = "REPLACE_WITH_VOICE_ID"
RATE_LIMIT_STATUS = 429  # retried up to MAX_ATTEMPTS times: a rejected request is not billed
SERVER_ERROR_STATUSES = {500, 502, 503, 504}  # retried once at most: a retry may be billed twice
MAX_ATTEMPTS = 5
MAX_SERVER_RETRIES = 1
FATAL_STATUSES = {401, 402, 403}  # bad key or quota: no later request can succeed
CONFIRM_ABOVE_CREDITS = 1500  # runs estimated above this need --yes
MIN_TRIMMED_BYTES = 1200  # about 0.15 s at 64 kbps: shorter means trimming left (almost) nothing
MIN_AUDIO_BYTES = 512  # anything smaller is an error body or a silent stub, not a clip
MAX_WAIT = 120.0
FOLDER_BUDGET_BYTES = 400 * 1024  # public/voice/README.md: keep the whole folder under about 400 KB

# The exact pattern of `clipKeyOfFile` in game/voiceLines.ts: a set name is valid when
# "<set>-1.mp3" matches it.
CLIP_FILE = re.compile(r"^([a-z0-9]+(?:-[a-z0-9]+)*)-[0-9]+\.mp3\Z")
LINE_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*\Z")
VOICE_ID = re.compile(r"^[a-z][a-z0-9_]*\Z")

TOP_KEYS = {"_comment", "sfx_model", "speech_model", "style", "voice", "voices", "speech_settings",
            "audition_lines", "sets"}
SET_KEYS = {"target", "takes", "duration", "mode", "lines", "prompt_influence"}
LINE_KEYS = {"id", "text", "prompt", "mode", "duration", "takes"}
VOICE_KEYS = {"description", "voice_id"}
AUDITION_KEYS = {"id", "text", "prompt"}
SPEECH_SETTING_RANGES = {"stability": (0.0, 1.0), "similarity_boost": (0.0, 1.0),
                         "style": (0.0, 1.0), "speed": (0.7, 1.2)}

FFMPEG_FILTER = ("silenceremove=start_periods=1:start_threshold=-45dB,areverse,"
                 "silenceremove=start_periods=1:start_threshold=-45dB,areverse,"
                 "loudnorm=I=-16:TP=-1.5")
CREDIT_LICENSE = ("ElevenLabs Terms of Service, generated on a paid plan, commercial use allowed "
                  "(https://elevenlabs.io/terms-of-use)")


class ScriptError(Exception):
    """A problem in voice.json, a reply from the API or an install that stops that piece of work."""


class FatalApiError(ScriptError):
    """An API error no further request can get past (bad key, no quota, unknown voice): stops the whole run."""


@dataclass(frozen=True)
class Voice:
    """One candidate voice: a description for sound-effects prompts and a speech-mode voice id."""

    id: str
    description: str
    voice_id: str

    @property
    def has_voice_id(self) -> bool:
        """Whether `voice_id` was filled in, rather than still the placeholder."""
        return bool(self.voice_id) and not self.voice_id.startswith(PLACEHOLDER_PREFIX)


@dataclass(frozen=True)
class Line:
    """One line of one clip set: the words, a vocalisation prompt and how to make it."""

    set: str
    id: str
    text: str
    prompt: str
    mode: str
    duration: float
    takes: int


@dataclass(frozen=True)
class ClipSet:
    """A clip set (`public/voice/<set>-<n>.mp3`): its lines and how many clips to install."""

    name: str
    target: int
    lines: Tuple[Line, ...]


@dataclass(frozen=True)
class Config:
    """The parsed voice.json."""

    sfx_model: str
    speech_model: str
    style: str
    voice: Voice
    voices: Dict[str, Voice]
    speech_settings: Dict[str, float]
    audition_lines: Tuple[Dict[str, str], ...]
    sets: Dict[str, ClipSet]
    influence: Dict[str, float]


def ascii_digits(text: object) -> bool:
    """True for a non-empty string of ASCII digits only (str.isdecimal also accepts other scripts' digits)."""
    return isinstance(text, str) and re.fullmatch(r"[0-9]+", text) is not None


def is_number(value: object) -> bool:
    """True for ints and floats, but not bools (which are ints in Python)."""
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def load_config(path: Path) -> Tuple[Config, List[str]]:
    """Parse and validate voice.json.

    Raises ScriptError listing every problem at once, so they are all fixed in one pass. Returns
    the config and a list of warnings (a voice id still being the placeholder is only a warning,
    since sound-effects mode does not need it).
    """
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError as error:
        raise ScriptError(f"{path.name}: cannot be read ({error})") from None
    except ValueError as error:
        raise ScriptError(f"{path.name}: not valid JSON ({error})") from None
    if not isinstance(data, dict):
        raise ScriptError(f"{path.name}: must be a JSON object")
    problems: List[str] = []
    warnings: List[str] = []
    unknown = sorted(set(data) - TOP_KEYS)
    if unknown:
        problems.append(f"{path.name}: unknown key(s) {', '.join(unknown)} (known: {', '.join(sorted(TOP_KEYS))})")

    sfx_model, speech_model, style = data.get("sfx_model"), data.get("speech_model"), data.get("style", "")
    for key, value in (("sfx_model", sfx_model), ("speech_model", speech_model)):
        if not isinstance(value, str) or not value:
            problems.append(f"{path.name}: needs a '{key}' string")
    if not isinstance(style, str):
        problems.append(f"{path.name}: 'style' must be a string")
        style = ""

    # Voices
    voices: Dict[str, Voice] = {}
    raw_voices = data.get("voices")
    if not isinstance(raw_voices, dict) or not raw_voices:
        problems.append(f"{path.name}: 'voices' must be an object with at least one voice")
        raw_voices = {}
    for key, entry in raw_voices.items():
        where = f"{path.name}: voices.{key}"
        if not VOICE_ID.match(key):
            problems.append(f"{where}: ids are lower case letters, digits and _")
        if not isinstance(entry, dict):
            problems.append(f"{where}: must be an object")
            continue
        extra = sorted(set(entry) - VOICE_KEYS)
        if extra:
            problems.append(f"{where}: unknown key(s) {', '.join(extra)} (known: {', '.join(sorted(VOICE_KEYS))})")
        description, voice_id = entry.get("description"), entry.get("voice_id", "")
        if not isinstance(description, str) or not description.strip():
            problems.append(f"{where}: needs a 'description'")
            continue
        if not isinstance(voice_id, str):
            problems.append(f"{where}: 'voice_id' must be a string")
            continue
        voices[key] = Voice(key, description.strip(), voice_id.strip())
    active = data.get("voice")
    if not isinstance(active, str) or active not in raw_voices:
        problems.append(f"{path.name}: 'voice' must name one of the voices ({', '.join(raw_voices)})")
    elif active in voices and not voices[active].has_voice_id:
        warnings.append(f"voice '{active}' has no speech voice_id yet (placeholder): sound-effects mode works, "
                        "speech mode needs one from the ElevenLabs voice library")

    # Speech settings
    settings = data.get("speech_settings", {})
    clean_settings: Dict[str, float] = {}
    if not isinstance(settings, dict):
        problems.append(f"{path.name}: 'speech_settings' must be an object")
    else:
        for key, value in settings.items():
            if key not in SPEECH_SETTING_RANGES:
                problems.append(f"{path.name}: speech_settings.{key}: unknown (known: {', '.join(SPEECH_SETTING_RANGES)})")
                continue
            low, high = SPEECH_SETTING_RANGES[key]
            if not is_number(value) or not low <= value <= high:
                problems.append(f"{path.name}: speech_settings.{key} must be {low} to {high}")
                continue
            clean_settings[key] = float(value)

    # Audition lines
    audition: List[Dict[str, str]] = []
    raw_audition = data.get("audition_lines")
    if not isinstance(raw_audition, list) or not raw_audition:
        problems.append(f"{path.name}: 'audition_lines' must be a non-empty list")
        raw_audition = []
    audition_seen: set = set()
    for index, entry in enumerate(raw_audition):
        where = f"{path.name}: audition_lines[{index}]"
        if not isinstance(entry, dict):
            problems.append(f"{where}: must be an object")
            continue
        extra = sorted(set(entry) - AUDITION_KEYS)
        if extra:
            problems.append(f"{where}: unknown key(s) {', '.join(extra)}")
        ok = all(isinstance(entry.get(k), str) and entry.get(k, "").strip() for k in AUDITION_KEYS)
        if not ok or not LINE_ID.match(str(entry.get("id", ""))):
            problems.append(f"{where}: needs 'id' (kebab-case), 'text' and 'prompt' strings")
            continue
        if len(entry["text"]) > MAX_SPEECH_TEXT:
            problems.append(f"{where}: 'text' must be up to {MAX_SPEECH_TEXT} characters")
            continue
        if entry["id"] in audition_seen:
            problems.append(f"{where}: duplicate id {entry['id']}")
            continue
        audition_seen.add(entry["id"])
        audition.append({k: entry[k].strip() for k in AUDITION_KEYS})

    # Sets
    sets: Dict[str, ClipSet] = {}
    influence: Dict[str, float] = {}
    raw_sets = data.get("sets")
    if not isinstance(raw_sets, dict) or not raw_sets:
        problems.append(f"{path.name}: 'sets' must be an object with at least one clip set")
        raw_sets = {}
    for name, entry in raw_sets.items():
        where = f"{path.name}: sets.{name}"
        if not CLIP_FILE.match(f"{name}-1.mp3"):
            problems.append(f"{where}: '{name}-1.mp3' would not match the game's clip pattern (lower case kebab-case)")
        if not isinstance(entry, dict):
            problems.append(f"{where}: must be an object")
            continue
        extra = sorted(set(entry) - SET_KEYS)
        if extra:
            problems.append(f"{where}: unknown key(s) {', '.join(extra)} (known: {', '.join(sorted(SET_KEYS))})")
        target, takes = entry.get("target"), entry.get("takes", 3)
        duration, mode = entry.get("duration", 1.5), entry.get("mode", "sfx")
        weight = entry.get("prompt_influence", DEFAULT_INFLUENCE)
        if isinstance(target, bool) or not isinstance(target, int) or target < 1:
            problems.append(f"{where}: 'target' must be a whole number above 0 (clips to install)")
        if isinstance(takes, bool) or not isinstance(takes, int) or takes < 1:
            problems.append(f"{where}: 'takes' must be a whole number above 0")
        if not is_number(duration) or not MIN_SECONDS <= duration <= MAX_SECONDS:
            problems.append(f"{where}: 'duration' must be {MIN_SECONDS} to {MAX_SECONDS} seconds")
        if mode not in MODES:
            problems.append(f"{where}: 'mode' must be one of {', '.join(MODES)}")
        if not is_number(weight) or not 0 <= weight <= 1:
            problems.append(f"{where}: 'prompt_influence' must be 0 to 1")
        raw_lines = entry.get("lines")
        if not isinstance(raw_lines, list) or not raw_lines:
            problems.append(f"{where}: 'lines' must be a non-empty list")
            continue
        lines: List[Line] = []
        seen: set = set()
        for index, item in enumerate(raw_lines):
            lwhere = f"{where}.lines[{index}]"
            if not isinstance(item, dict):
                problems.append(f"{lwhere}: must be an object")
                continue
            extra = sorted(set(item) - LINE_KEYS)
            if extra:
                problems.append(f"{lwhere}: unknown key(s) {', '.join(extra)} (known: {', '.join(sorted(LINE_KEYS))})")
            line_id, text, prompt = item.get("id"), item.get("text"), item.get("prompt")
            line_mode = item.get("mode", mode)
            line_duration, line_takes = item.get("duration", duration), item.get("takes", takes)
            if not isinstance(line_id, str) or not LINE_ID.match(line_id):
                problems.append(f"{lwhere}: 'id' must be lower case kebab-case")
                continue
            if line_id in seen:
                problems.append(f"{lwhere}: duplicate id {line_id}")
            seen.add(line_id)
            if not isinstance(text, str) or not text.strip() or len(text) > MAX_SPEECH_TEXT:
                problems.append(f"{lwhere}: needs 'text' (the words, up to {MAX_SPEECH_TEXT} characters)")
            if not isinstance(prompt, str) or not prompt.strip():
                problems.append(f"{lwhere}: needs a 'prompt' (a description of the vocalisation)")
            if line_mode not in MODES:
                problems.append(f"{lwhere}: 'mode' must be one of {', '.join(MODES)}")
            if not is_number(line_duration) or not MIN_SECONDS <= line_duration <= MAX_SECONDS:
                problems.append(f"{lwhere}: 'duration' must be {MIN_SECONDS} to {MAX_SECONDS} seconds")
            if isinstance(line_takes, bool) or not isinstance(line_takes, int) or line_takes < 1:
                problems.append(f"{lwhere}: 'takes' must be a whole number above 0")
            if not any(p.startswith(lwhere + ":") for p in problems):
                lines.append(Line(name, line_id, text.strip(), prompt.strip(), line_mode,
                                  float(line_duration), line_takes))
        if lines and isinstance(target, int) and not isinstance(target, bool) and target >= 1:
            if target > sum(l.takes for l in lines):
                problems.append(f"{where}: target {target} exceeds the total takes available ({sum(l.takes for l in lines)})")
            sets[name] = ClipSet(name, target, tuple(lines))
            influence[name] = float(weight) if is_number(weight) and 0 <= weight <= 1 else DEFAULT_INFLUENCE

    # Prompt length with voice description and style, for every voice (the longest case).
    for clip_set in sets.values():
        for line in clip_set.lines:
            for voice in voices.values():
                length = len(sfx_prompt(line.prompt, voice, style))
                if length > MAX_PROMPT:
                    problems.append(f"{path.name}: {line.set}/{line.id} with voice {voice.id}: prompt is {length} "
                                    f"characters; the API takes at most {MAX_PROMPT}")
                    break
    for item in audition:
        for voice in voices.values():
            if len(sfx_prompt(item["prompt"], voice, style)) > MAX_PROMPT:
                problems.append(f"{path.name}: audition line {item['id']} with voice {voice.id}: prompt too long")
                break

    if problems:
        raise ScriptError("\n".join(problems))
    config = Config(str(sfx_model), str(speech_model), style.strip(), voices[active], voices,  # type: ignore[index]
                    clean_settings, tuple(audition), sets, influence)
    return config, warnings


def sfx_prompt(prompt: str, voice: Voice, style: str) -> str:
    """The line's own prompt first, so it carries the most weight, then the voice and shared style."""
    prompt = prompt.strip()
    if prompt and prompt[-1] not in ".!?":
        prompt += "."
    return " ".join(part for part in (prompt, voice.description, style.strip()) if part)


def select(config: Config, names: List[str]) -> List[ClipSet]:
    """The named sets, or every set when none are named."""
    if not names:
        return list(config.sets.values())
    unknown = [n for n in names if n not in config.sets]
    if unknown:
        raise ScriptError(f"no clip set called {', '.join(unknown)}; known: {', '.join(config.sets)}")
    return [config.sets[n] for n in dict.fromkeys(names)]


def request_for(config: Config, line_prompt: str, text: str, mode: str, duration: float,
                voice: Voice, influence: float, preview: bool = False) -> Tuple[str, Dict[str, object]]:
    """The API path and JSON body for one take.

    @returns (path without the query, body). Raises ScriptError for speech mode without a voice id.
    """
    if mode == "sfx":
        return "/v1/sound-generation", {
            "text": sfx_prompt(line_prompt, voice, config.style),
            "model_id": config.sfx_model,
            "duration_seconds": duration,
            "prompt_influence": influence,
            "loop": False,
        }
    if not voice.has_voice_id and preview:
        # A dry run shows the request shape; the placeholder is marked so it is never mistaken for an id.
        path = f"/v1/text-to-speech/<VOICE_ID of '{voice.id}': NOT SET, fill it in voice.json>"
        body = {"text": text, "model_id": config.speech_model}
        if config.speech_settings:
            body["voice_settings"] = dict(config.speech_settings)
        return path, body
    if not voice.has_voice_id:
        raise ScriptError(f"speech mode needs a voice_id for voice '{voice.id}': fill it in voice.json "
                          "from the ElevenLabs voice library (it is still the placeholder)")
    body: Dict[str, object] = {"text": text, "model_id": config.speech_model}
    if config.speech_settings:
        body["voice_settings"] = dict(config.speech_settings)
    return f"/v1/text-to-speech/{urllib.parse.quote(voice.voice_id, safe='')}", body


def fingerprint(path: str, body: Dict[str, object], output_format: str, takes: int, text: str) -> str:
    """What a line's set of takes was made from; a change in any of it means they are out of date.

    `text` is included for both modes: in sound-effects mode it is not sent, but CREDITS.md quotes it.
    """
    return hashlib.sha256(json.dumps([path, body, output_format, takes, text], sort_keys=True).encode()).hexdigest()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse to follow redirects, so the xi-api-key header can never be forwarded to another host."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def looks_like_audio(data: bytes) -> bool:
    """Whether bytes look like a real MP3: not tiny, and starting with an ID3 tag or an MP3 frame sync.

    Why: an error body or a stub must never be installed as a clip or recorded as a finished take.
    """
    if len(data) < MIN_AUDIO_BYTES:
        return False
    return data[:3] == b"ID3" or (data[0] == 0xFF and (data[1] & 0xE0) == 0xE0)


def sent_nothing(error: BaseException) -> bool:
    """Whether a network error happened before the request could have reached the server.

    Only an error urllib wrapped in URLError while connecting counts (judged by its `.reason`: DNS
    failure, refused connection, TLS failure). A bare SSLError, OSError, HTTPException or timeout
    raised while reading the reply comes after the request went out, so the server may have billed it.
    """
    if not isinstance(error, urllib.error.URLError) or isinstance(error, urllib.error.HTTPError):
        return False
    return isinstance(error.reason, (socket.gaierror, ConnectionRefusedError, ssl.SSLError, ssl.CertificateError))


def generate(path: str, body: Dict[str, object], output_format: str, api_key: str) -> bytes:
    """Send one request and return the audio bytes.

    Rate limits (429) and errors raised before the request was sent are retried up to MAX_ATTEMPTS
    times. A server error (5xx) or a failure after the request was sent is retried once at most and
    says so, since a retry may be billed twice. 401/402/403 (and
    404 for speech, an unknown voice) raise FatalApiError: no later request can succeed.
    """
    url = f"{API_HOST}{path}?{urllib.parse.urlencode({'output_format': output_format})}"
    data = json.dumps(body).encode()
    attempt, server_retries = 0, 0
    while True:
        attempt += 1
        request = urllib.request.Request(
            url, data=data, method="POST",
            headers={"Content-Type": "application/json", "xi-api-key": api_key},
        )
        note = ""
        try:
            with _OPENER.open(request, timeout=180) as response:
                audio = response.read()
            if not looks_like_audio(audio):
                raise ScriptError(f"the API reply is not an MP3 ({len(audio)} bytes)")
            return audio
        except urllib.error.HTTPError as error:
            detail = error.read().decode(errors="replace")[:400]
            code = error.code
            if code in FATAL_STATUSES or (code == 404 and "text-to-speech" in path):
                hint = {401: " (is ELEVENLABS_API_KEY valid?)", 402: " (out of credits or plan limit?)",
                        403: " (key lacks permission, or plan/quota problem?)",
                        404: " (does the voice_id exist and is it available to this account?)"}[code]
                raise FatalApiError(f"HTTP {code}: {detail}{hint}") from None
            if code == RATE_LIMIT_STATUS and attempt < MAX_ATTEMPTS:
                retry_after = (error.headers.get("Retry-After", "") or "").strip()
                wait = float(retry_after) if ascii_digits(retry_after) else 2.0 ** attempt
            elif code in SERVER_ERROR_STATUSES and server_retries < MAX_SERVER_RETRIES:
                server_retries += 1
                wait = 2.0 ** attempt
                note = " (a retry after a server error may be billed twice)"
            else:
                raise ScriptError(f"HTTP {code}: {detail}") from None
        except (urllib.error.URLError, OSError, http.client.HTTPException) as error:
            if sent_nothing(error):
                # DNS failure, connection refused or TLS failure: the request never left, so nothing was billed.
                if attempt >= MAX_ATTEMPTS:
                    raise ScriptError(f"network error: {getattr(error, 'reason', error)}") from None
                wait = 2.0 ** attempt
            elif server_retries < MAX_SERVER_RETRIES:
                # A timeout, reset or short read can happen after the server generated (and billed) the clip.
                server_retries += 1
                wait = 2.0 ** attempt
                note = " (the request may have reached the server: a retry may be billed twice)"
            else:
                raise ScriptError(f"network error after the request was sent (it may have been billed): "
                                  f"{getattr(error, 'reason', error)}") from None
        wait = min(wait, MAX_WAIT)
        print(f"    retrying in {wait:.0f}s (attempt {attempt + 1}){note}", file=sys.stderr)
        time.sleep(wait)


def write_atomic(path: Path, data: bytes) -> None:
    """Write via a temporary file so an interrupted run never leaves half a file."""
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


def take_path(line: Line, number: int) -> Path:
    """Where take [number] (counting from 1) of [line] is kept."""
    return TAKES_DIR / line.set / f"{line.id}_take_{number:02d}.mp3"


def load_manifest() -> Dict[str, Dict[str, str]]:
    """The "set/line" -> {fingerprint, mode, voice} table of finished takes; empty if none yet."""
    if not MANIFEST_FILE.exists():
        return {}
    try:
        data = json.loads(MANIFEST_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = None
    if not isinstance(data, dict):
        raise ScriptError(f"{MANIFEST_FILE.relative_to(REPO_DIR)} is damaged; delete it to regenerate every line")
    return data


def entry_of(manifest: Dict[str, Dict[str, str]], key: str) -> Dict[str, str]:
    """The manifest entry for `key`, or an empty one when it is missing or not an object (damaged file)."""
    entry = manifest.get(key)
    return entry if isinstance(entry, dict) else {}


def save_manifest(manifest: Dict[str, Dict[str, str]]) -> None:
    """Persist the manifest."""
    write_atomic(MANIFEST_FILE, json.dumps(manifest, indent=1, sort_keys=True).encode())


def clear_takes(line: Line) -> None:
    """Move a line's old takes into `<set>/previous/<time>/` before making new ones, so none from
    an older prompt can be installed by mistake, yet a take you liked is never lost."""
    old = sorted((TAKES_DIR / line.set).glob(f"{line.id}_take_*.mp3"))
    if not old:
        return
    keep = TAKES_DIR / line.set / "previous" / time.strftime("%Y%m%d-%H%M%S")
    keep.mkdir(parents=True, exist_ok=True)
    for take in old:
        take.replace(keep / take.name)
    print(f"    kept the old takes in {keep.relative_to(REPO_DIR)}")


def run_generation(config: Config, chosen: List[ClipSet], args: argparse.Namespace) -> int:
    """Generate (or dry-run) takes for the chosen sets, skipping lines that are up to date.

    Prints the request count and estimated credits before sending anything; a large run needs --yes.
    """
    manifest = load_manifest()
    todo: List[Tuple[Line, int, str, Dict[str, object], str, str]] = []
    skipped = 0
    for clip_set in chosen:
        for line in clip_set.lines:
            mode = args.mode or line.mode
            takes = args.takes or line.takes
            path, body = request_for(config, line.prompt, line.text, mode, line.duration,
                                     config.voice, config.influence[clip_set.name], preview=args.dry_run)
            stamp = fingerprint(path, body, args.format, takes, line.text)
            have_all = all(take_path(line, n).is_file() for n in range(1, takes + 1))
            entry = entry_of(manifest, f"{line.set}/{line.id}")
            if args.force or entry.get("fingerprint") != stamp or not have_all:
                todo.append((line, takes, path, body, stamp, mode))
            else:
                skipped += 1
    credits = print_totals(skipped, [(l.duration, t, m, b) for l, t, _, b, _, m in todo])
    if args.dry_run or not todo:
        for line, takes, path, body, _, mode in todo:
            print(f"  {line.set}/{line.id}: {takes}x {mode}: POST {path}?output_format={args.format}")
            print("    " + json.dumps(body, ensure_ascii=False))
        return 0
    require_confirmation(credits, args)
    api_key = require_key()
    failed = 0
    for index, (line, takes, path, body, stamp, mode) in enumerate(todo, 1):
        print(f"  [{index}/{len(todo)}] {line.set}/{line.id}: {takes} take(s), {mode}", flush=True)
        manifest.pop(f"{line.set}/{line.id}", None)  # a run stopped halfway regenerates this line
        save_manifest(manifest)
        clear_takes(line)
        ok = True
        for number in range(1, takes + 1):
            try:
                write_atomic(take_path(line, number), generate(path, body, args.format, api_key))
            except FatalApiError as error:
                raise ScriptError(f"stopping the run, no later request could succeed: {error}") from None
            except ScriptError as error:
                ok = False
                print(f"    take {number} failed: {error}", file=sys.stderr)
            time.sleep(args.delay)
        if ok:
            manifest[f"{line.set}/{line.id}"] = {"fingerprint": stamp, "mode": mode, "voice": config.voice.id,
                                                  "format": args.format, "takes": str(takes)}
            save_manifest(manifest)
        else:
            failed += 1
    print(f"Done: {len(todo) - failed} line(s) generated, {failed} with failed takes. Takes in "
          f"{TAKES_DIR.relative_to(REPO_DIR)}/<set>/; install with --install <set> <line>/<take>,...")
    return 1 if failed else 0


def print_totals(skipped: int, work: List[Tuple[float, int, str, Dict[str, object]]]) -> float:
    """Say how many lines are up to date and what the rest will cost, roughly.

    @returns the estimated credits, for the confirmation check.
    """
    sfx_seconds = sum(d * t for d, t, m, _ in work if m == "sfx")
    chars = sum(len(str(b["text"])) * t for _, t, m, b in work if m == "speech")
    credits = sfx_seconds * CREDITS_PER_SECOND + chars * CREDITS_PER_CHAR
    requests = sum(t for _, t, _, _ in work)
    print(f"{skipped} line(s) up to date, {len(work)} to generate: {requests} paid request(s) "
          f"({sfx_seconds:.1f} s of sound effects, {chars} characters of speech), "
          f"about {credits:,.0f} credits (estimate)")
    return credits


def require_confirmation(credits: float, args: argparse.Namespace) -> None:
    """Stop a run estimated above CONFIRM_ABOVE_CREDITS unless --yes was given."""
    if credits > CONFIRM_ABOVE_CREDITS and not args.yes:
        raise ScriptError(f"this run is estimated at {credits:,.0f} credits, above {CONFIRM_ABOVE_CREDITS:,}; "
                          "check with --dry-run, then add --yes to go ahead (or name fewer sets)")


def require_key() -> str:
    """The API key from the environment, or a clear stop."""
    key = os.environ.get("ELEVENLABS_API_KEY", "")
    if not key:
        raise ScriptError('No ELEVENLABS_API_KEY: run this through scripts/with_keys.sh (scripts/audio/README.md)')
    return key


def run_audition(config: Config, args: argparse.Namespace) -> int:
    """Make the same few lines with every candidate voice, into separate folders to listen to.

    Why: comparing candidate voices; hearing the voices on identical lines is the fastest
    way to choose. Sound-effects mode uses each voice's description; speech mode (--mode speech)
    needs its voice_id and skips voices that still have the placeholder (a dry run previews them).
    Each clip is fingerprinted like a set's lines, so editing a voice description or an audition
    line makes the next run regenerate it.
    """
    mode = args.mode or "sfx"
    takes = args.takes or 1
    voices = list(config.voices.values())
    if args.voices:
        unknown = [v for v in args.voices if v not in config.voices]
        if unknown:
            raise ScriptError(f"no voice called {', '.join(unknown)}; known: {', '.join(config.voices)}")
        voices = [config.voices[v] for v in dict.fromkeys(args.voices)]
    manifest = load_manifest()
    jobs: List[Tuple[Path, str, Dict[str, object], str, str]] = []
    work: List[Tuple[float, int, str, Dict[str, object]]] = []
    skipped = 0
    for voice in voices:
        if mode == "speech" and not voice.has_voice_id and not args.dry_run:
            print(f"  skipping {voice.id}: no speech voice_id yet (placeholder in voice.json)")
            continue
        for item in config.audition_lines:
            path, body = request_for(config, item["prompt"], item["text"], mode, 1.5, voice,
                                     DEFAULT_INFLUENCE, preview=args.dry_run)
            stamp = fingerprint(path, body, args.format, 1, item["text"])
            for number in range(1, takes + 1):
                target = AUDITION_DIR / voice.id / f"{item['id']}_{mode}_take_{number:02d}.mp3"
                key = f"_audition/{voice.id}/{target.stem}"
                if args.force or not target.is_file() or entry_of(manifest, key).get("fingerprint") != stamp:
                    jobs.append((target, path, body, key, stamp))
                    work.append((1.5, 1, mode, body))
                else:
                    skipped += 1
    credits = print_totals(skipped, work)
    if args.dry_run or not jobs:
        for target, path, body, _, _ in jobs:
            print(f"  POST {path}?output_format={args.format} -> {target.relative_to(REPO_DIR)}")
            print("    " + json.dumps(body, ensure_ascii=False))
        return 0
    require_confirmation(credits, args)
    api_key = require_key()
    failed = 0
    for index, (target, path, body, key, stamp) in enumerate(jobs, 1):
        print(f"  [{index}/{len(jobs)}] {target.relative_to(REPO_DIR)}", flush=True)
        try:
            write_atomic(target, generate(path, body, args.format, api_key))
            manifest[key] = {"fingerprint": stamp, "mode": mode}
            save_manifest(manifest)
        except FatalApiError as error:
            raise ScriptError(f"stopping the run, no later request could succeed: {error}") from None
        except ScriptError as error:
            failed += 1
            print(f"    failed: {error}", file=sys.stderr)
        time.sleep(args.delay)
    print(f"Done. Listen in {AUDITION_DIR.relative_to(REPO_DIR)}/<voice>/, then set 'voice' in voice.json.")
    return 1 if failed else 0


def process_clip(source: bytes) -> Tuple[bytes, Optional[str]]:
    """Mono, 64 kbps, silence trimmed and loudness normalised, as public/voice/README.md describes.

    Returns the MP3 bytes and a warning when ffmpeg is missing (then the API's MP3 is returned as-is).
    """
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return source, "ffmpeg not found: installed the API's MP3 as-is, without trimming, loudness normalisation or mono/64k"
    with tempfile.TemporaryDirectory() as folder:
        src, out = Path(folder) / "in.mp3", Path(folder) / "out.mp3"
        src.write_bytes(source)
        try:
            result = subprocess.run(
                [ffmpeg, "-y", "-loglevel", "error", "-i", str(src), "-af", FFMPEG_FILTER,
                 "-map", "0:a", "-map_metadata", "-1", "-ac", "1", "-ar", "44100", "-b:a", "64k", str(out)],
                capture_output=True, timeout=120)
        except (OSError, subprocess.TimeoutExpired) as error:
            raise ScriptError(f"ffmpeg could not run: {error}") from None
        if result.returncode != 0 or not out.is_file() or out.stat().st_size == 0:
            raise ScriptError(f"ffmpeg failed: {result.stderr.decode(errors='replace').strip()[:300] or 'no output (the clip may be silent)'}")
        trimmed = out.read_bytes()
        if len(trimmed) < MIN_TRIMMED_BYTES:
            raise ScriptError(f"the clip is empty or nearly empty after silence trimming ({len(trimmed)} bytes, "
                              "under about 0.15 s): pick another take")
        return trimmed, None


def parse_picks(clip_set: ClipSet, picks: str) -> List[Tuple[Line, int]]:
    """Turn "ouch/2,oof/1" into (line, take number) pairs, naming every problem.

    Rejects a pick listed twice: it would install the same take under two names.
    """
    lines = {line.id: line for line in clip_set.lines}
    result: List[Tuple[Line, int]] = []
    seen: set = set()
    for token in picks.split(","):
        name, _, number = token.strip().partition("/")
        if name not in lines or not ascii_digits(number) or int(number) < 1:
            raise ScriptError(f"picks look like line/take,line/take (such as {clip_set.lines[0].id}/2); "
                              f"got {token!r}; lines of {clip_set.name}: {', '.join(lines)}")
        if (name, int(number)) in seen:
            raise ScriptError(f"{name}/{int(number)} is picked twice; each pick becomes its own clip")
        seen.add((name, int(number)))
        result.append((lines[name], int(number)))
    return result


def current_fingerprint(config: Config, line: Line, entry: Dict[str, str]) -> Optional[str]:
    """The fingerprint the line's takes would have if made now, from the mode, voice, format and take
    count recorded when they were made. None when that cannot be worked out (old or damaged manifest)."""
    try:
        voice = config.voices.get(entry.get("voice", ""))
    except TypeError:  # an unhashable value in a damaged manifest
        return None
    mode = entry.get("mode")
    if voice is None or mode not in MODES or not isinstance(entry.get("format"), str) or not entry.get("format") or not ascii_digits(str(entry.get("takes", ""))):
        return None
    try:
        path, body = request_for(config, line.prompt, line.text, mode, line.duration,
                                 voice, config.influence[line.set])
    except ScriptError:
        return None
    return fingerprint(path, body, entry["format"], int(str(entry["takes"])), line.text)


def credit_cell(text: str) -> str:
    """Make text safe inside a Markdown table cell: no pipes, no line breaks."""
    return " ".join(text.replace("|", "\\|").split())


def build_credits(installed: List[Tuple[str, Line, str]], removed: List[str]) -> str:
    """The new CREDITS.md text: a row per installed clip, rows of removed clips dropped.

    The template's example rows are removed along with their note once real rows exist. Computed in
    memory so a problem is found before any file is written.
    """
    lines = CREDITS_FILE.read_text(encoding="utf-8").splitlines()
    gone = {f"| `{name}` |" for name in removed} | {f"| `{name}` |" for name, _, _ in installed}
    kept = [l for l in lines if not l.startswith("| _(example)_") and not l.startswith("Remove the example rows")
            and not any(l.startswith(prefix) for prefix in gone)]
    while kept and kept[-1] == "":
        kept.pop()
    rows = [f'| `{name}` | "{credit_cell(line.text)}" | ElevenLabs, generated for this game ({credit_cell(how)}) '
            f'| ElevenLabs (generated) | {CREDIT_LICENSE} |' for name, line, how in installed]
    last_table = max((i for i, l in enumerate(kept) if l.startswith("|")), default=len(kept) - 1)
    kept[last_table + 1:last_table + 1] = rows
    return "\n".join(kept) + "\n"


MANIFEST_NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*-[0-9]+\.mp3$")  # same rule as scripts/voice-manifest.mjs


def manifest_text() -> str:
    """The text of public/voice/manifest.json for the clips now in the folder.

    Mirrors scripts/voice-manifest.mjs exactly: the `.mp3` files whose names match the clip pattern,
    sorted, as `{"files": [...]}` with two-space indent and a trailing newline. Built here so that
    no external process can fail after clips have been moved.
    """
    files = sorted(p.name for p in VOICE_DIR.glob("*.mp3") if MANIFEST_NAME.match(p.name))
    return json.dumps({"files": files}, indent=2) + "\n"


def remove_stale_temp_files() -> None:
    """Delete `*.tmp` files an interrupted earlier install left in public/voice/."""
    for path in VOICE_DIR.glob("*.tmp"):
        path.unlink(missing_ok=True)
        print(f"  removed leftover {path.relative_to(REPO_DIR)}")


def install(config: Config, clip_set: ClipSet, picks: str, replace: bool, allow_stale: bool) -> None:
    """Install the chosen takes as `public/voice/<set>-<n>.mp3`, validating everything first.

    Every pick is validated (manifest entry, unchanged settings, active voice, a real MP3) and
    post-processed in memory before any file in public/voice/ changes. The commit phase is then
    only file writes, in this order: stage all new clips as temp files, rename each over its final
    name, delete leftover old clips (with `--replace`), write CREDITS.md and manifest.json (each via
    temp file and rename). If a write fails, the message says what state was left and how to recover.

    Refuses a line whose takes are missing from the manifest, were made from settings that differ
    from the current voice.json (text, prompt, voice, duration, settings), or were made with a
    different voice than the active one, so a set never mixes voices. `allow_stale` overrides.
    """
    if not CREDITS_FILE.is_file():
        raise ScriptError(f"{CREDITS_FILE.relative_to(REPO_DIR)} is missing; nothing was installed")
    manifest = load_manifest()
    chosen = parse_picks(clip_set, picks)
    prepared: List[Tuple[Line, str, bytes]] = []  # line, how it was made, processed MP3
    warning: Optional[str] = None
    for line, number in chosen:
        raw_entry = manifest.get(f"{line.set}/{line.id}")
        if raw_entry is not None and not isinstance(raw_entry, dict):
            raise ScriptError(f"{line.set}/{line.id}: its manifest entry is damaged; regenerate this line with --force")
        entry = entry_of(manifest, f"{line.set}/{line.id}")
        if not entry:
            raise ScriptError(f"{line.set}/{line.id} has no complete set of takes; generate it first")
        if entry.get("voice") != config.voice.id and not allow_stale:
            raise ScriptError(f"{line.set}/{line.id}: these takes were made with voice '{entry.get('voice', '?')}' but the "
                              f"active voice is '{config.voice.id}'. Regenerate the line with --force, or pass "
                              "--allow-stale to install them anyway (a set would then mix voices)")
        expected_fp = current_fingerprint(config, line, entry)
        if (expected_fp is None or entry.get("fingerprint") != expected_fp) and not allow_stale:
            raise ScriptError(f"{line.set}/{line.id}: voice.json (text, prompt, voice, duration or settings) changed "
                              "since these takes were made, or the manifest is from an older version. Regenerate "
                              "the line with --force, or pass --allow-stale to install them anyway "
                              "(CREDITS.md will quote the current text)")
        source = take_path(line, number)
        if not source.is_file():
            raise ScriptError(f"no such take: {source.relative_to(REPO_DIR)}")
        raw = source.read_bytes()
        if not looks_like_audio(raw):
            raise ScriptError(f"{source.relative_to(REPO_DIR)} does not look like an MP3 ({len(raw)} bytes); generate it again")
        audio, warning = process_clip(raw)
        prepared.append((line, f"{entry.get('mode', '?')}, voice {entry.get('voice', '?')}", audio))

    pattern = re.compile(rf"^{re.escape(clip_set.name)}-([0-9]+)\.mp3$")
    existing = sorted(p for p in VOICE_DIR.glob(f"{clip_set.name}-*.mp3") if pattern.match(p.name))
    start = 1 if replace else max([int(pattern.match(p.name).group(1)) for p in existing], default=0) + 1  # type: ignore[union-attr]
    installed = [(f"{clip_set.name}-{start + i}.mp3", line, how) for i, (line, how, _) in enumerate(prepared)]
    new_names = {name for name, _, _ in installed}
    leftovers = [p for p in existing if p.name not in new_names] if replace else []
    credits_text = build_credits(installed, [p.name for p in leftovers])

    remove_stale_temp_files()
    staged = [(VOICE_DIR / (name + ".tmp"), VOICE_DIR / name) for name, _, _ in installed]
    renamed: List[str] = []  # clips this run already replaced or created
    deleted: List[str] = []
    wrote: List[str] = []  # CREDITS.md / manifest.json, once rewritten
    try:
        for (tmp, _), (_, _, audio) in zip(staged, prepared):
            tmp.write_bytes(audio)
        for tmp, final in staged:
            tmp.replace(final)
            renamed.append(final.name)
        for path in leftovers:
            path.unlink()
            deleted.append(path.name)
        write_atomic(CREDITS_FILE, credits_text.encode("utf-8"))
        wrote.append(CREDITS_FILE.name)
        write_atomic(MANIFEST_FILE_VOICE, manifest_text().encode("utf-8"))
        wrote.append(MANIFEST_FILE_VOICE.name)
    except OSError as error:
        for tmp, _ in staged:
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
        raise ScriptError(recovery_message(error, len(installed), renamed, deleted, wrote,
                                           {p.name for p in existing})) from None
    except BaseException:
        for tmp, _ in staged:
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
        if renamed or deleted or wrote:
            print(recovery_message(OSError("interrupted"), len(installed), renamed, deleted, wrote,
                                   {p.name for p in existing}), file=sys.stderr)
        raise
    for name, line, how in installed:
        print(f"  {take_label(line)} -> public/voice/{name} ({(VOICE_DIR / name).stat().st_size / 1024:.1f} KB)")
    print(f"  updated {CREDITS_FILE.relative_to(REPO_DIR)} ({len(installed)} row(s)) and manifest.json")
    if warning:
        print(f"WARNING: {warning}. Install it with `brew install ffmpeg` and re-run with --replace.", file=sys.stderr)
    total = sum(p.stat().st_size for p in VOICE_DIR.glob("*.mp3"))
    if total > FOLDER_BUDGET_BYTES:
        print(f"WARNING: public/voice/ is {total / 1024:.0f} KB, over the ~400 KB budget.", file=sys.stderr)
    count = len(installed) if replace else len(existing) + len(installed)
    if count != clip_set.target:
        print(f"Note: {clip_set.name} now has {count} clip(s); target is {clip_set.target}.")


def recovery_message(error: OSError, total: int, renamed: List[str], deleted: List[str],
                     wrote: List[str], existed_before: set) -> str:
    """Say exactly what a failed install changed in public/voice/ and how to undo it.

    Git recovery is only suggested when this run changed something, and only for the files it
    touched: `git restore` also discards any other uncommitted changes in those files.
    """
    touched = renamed + deleted + wrote
    if not touched:
        return (f"install stopped on a file error ({error}). Nothing in public/voice/ was changed "
                "(temporary files were removed). Fix the cause and install again.")
    created = [n for n in renamed if n not in existed_before]
    restorable = [n for n in touched if n not in created]
    lines = [f"install stopped on a file error ({error}).",
             f"{len(renamed)} of {total} clips were already replaced or created: {', '.join(renamed) or 'none'}."]
    if deleted:
        lines.append(f"Deleted old clips: {', '.join(deleted)}.")
    if wrote:
        lines.append(f"Rewritten: {', '.join(wrote)}.")
    lines.append("This run touched: " + ", ".join(f"public/voice/{n}" for n in touched) + ".")
    if restorable:
        lines.append("If those files had no uncommitted changes before this run, undo with: git restore "
                     + " ".join(f"public/voice/{n}" for n in restorable)
                     + " (this also discards any other uncommitted changes in them).")
    if created:
        lines.append("Delete the files this run created: " + ", ".join(f"public/voice/{n}" for n in created) + ".")
    lines.append("Or finish by hand: check the CREDITS.md rows for the new clips and run `npm run voice:manifest`.")
    return " ".join(lines)


def take_label(line: Line) -> str:
    """A short "set/line" label for progress messages."""
    return f"{line.set}/{line.id}"


def list_sets(config: Config) -> None:
    """Print the voices, then each set with its lines, target and clips already installed."""
    print(f"active voice: {config.voice.id}; sfx model {config.sfx_model}; speech model {config.speech_model}")
    for voice in config.voices.values():
        print(f"  voice {voice.id}: {voice.description} [speech voice_id: {'set' if voice.has_voice_id else 'placeholder'}]")
    for clip_set in config.sets.values():
        have = len([p for p in VOICE_DIR.glob(f"{clip_set.name}-*.mp3") if re.match(rf"^{re.escape(clip_set.name)}-[0-9]+\.mp3$", p.name)])
        print(f"{clip_set.name}: target {clip_set.target}, installed {have}")
        for line in clip_set.lines:
            print(f"    {line.id:<16} {line.mode:<6} {line.takes}x {line.duration:g}s  \"{line.text}\"")


def non_negative_seconds(text: str) -> float:
    """argparse type for --delay: a number of seconds, never negative."""
    try:
        value = float(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"{text!r} is not a number") from None
    if not math.isfinite(value) or value < 0:
        raise argparse.ArgumentTypeError("must be a finite number, 0 or more")
    return value


def all_requests_hint() -> str:
    """How many paid requests `--all` makes at the default take counts, for the help text."""
    try:
        config, _ = load_config(VOICE_FILE)
    except (ScriptError, OSError):
        return "every set"
    count = sum(line.takes for clip_set in config.sets.values() for line in clip_set.lines)
    return f"every set ({count} paid requests at the voice.json take counts: check --dry-run first)"


def main() -> int:
    """Parse arguments, then check voice.json, list, audition, install or generate."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("sets", nargs="*", help="clip set names from voice.json (or use --all)")
    parser.add_argument("--check", action="store_true", help="validate voice.json and stop; sends nothing")
    parser.add_argument("--list", action="store_true", help="print the voices, sets, lines and installed clip counts")
    parser.add_argument("--dry-run", action="store_true", help="print the requests that would be sent and their cost, send nothing")
    parser.add_argument("--all", action="store_true", help=f"generate {all_requests_hint()}")
    parser.add_argument("--yes", action="store_true", help=f"confirm a run estimated above {CONFIRM_ABOVE_CREDITS:,} credits")
    parser.add_argument("--allow-stale", action="store_true", help="with --install: accept takes made from settings that have since changed")
    parser.add_argument("--audition", action="store_true", help="make the audition lines with every candidate voice")
    parser.add_argument("--voices", nargs="+", metavar="VOICE", help="with --audition: only these voices")
    parser.add_argument("--mode", choices=MODES, help="override the generation mode (default: per set in voice.json; audition: sfx)")
    parser.add_argument("--force", action="store_true", help="regenerate even if unchanged")
    parser.add_argument("--takes", type=int, help="takes per line, overriding voice.json")
    parser.add_argument("--format", default=None, help=f"API output format, an mp3_* one (default {DEFAULT_FORMAT})")
    parser.add_argument("--delay", type=non_negative_seconds, default=None, help="seconds between requests (default 1)")
    parser.add_argument("--install", nargs=2, metavar=("SET", "PICKS"),
                        help="install takes as public/voice/<set>-<n>.mp3, such as: --install crash ouch/2,oof/1")
    parser.add_argument("--replace", action="store_true", help="with --install: remove the set's existing clips first")
    args = parser.parse_args()
    if args.format is not None and not FORMAT.match(args.format):
        parser.error("--format must be an mp3 format such as mp3_44100_128 (installed clips are MP3 files)")
    if args.takes is not None and args.takes < 1:
        parser.error("--takes must be 1 or more")
    actions = [name for name, on in (("--check", args.check), ("--list", args.list), ("--install", bool(args.install)),
                                     ("--audition", args.audition)) if on]
    if len(actions) > 1:
        parser.error(f"{' and '.join(actions)} cannot be combined")
    if args.install:
        extras = [name for name, on in (("set names", bool(args.sets)), ("--all", args.all), ("--dry-run", args.dry_run),
                                        ("--force", args.force), ("--takes", args.takes is not None),
                                        ("--mode", args.mode is not None), ("--delay", args.delay is not None),
                                        ("--format", args.format is not None), ("--voices", bool(args.voices)),
                                        ("--yes", args.yes)) if on]
        if extras:
            parser.error(f"--install takes only a set, its picks, --replace and --allow-stale (not {', '.join(extras)})")
    if args.replace and not args.install:
        parser.error("--replace only applies to --install")
    if args.allow_stale and not args.install:
        parser.error("--allow-stale only applies to --install")
    if args.voices and not args.audition:
        parser.error("--voices only applies to --audition")
    if args.audition and (args.sets or args.all):
        parser.error("--audition makes the audition lines; it takes no set names or --all")
    if args.all and args.sets:
        parser.error("give set names or --all, not both")
    generating = not (args.check or args.list or args.install or args.audition)
    if generating and not args.sets and not args.all:
        parser.print_usage(sys.stderr)
        print("name the clip sets to generate (see --list), or pass --all. Nothing was sent.", file=sys.stderr)
        return 2
    args.format = args.format or DEFAULT_FORMAT
    args.delay = 1.0 if args.delay is None else args.delay

    try:
        config, warnings = load_config(VOICE_FILE)
    except ScriptError as error:
        print(f"Problems in {VOICE_FILE.name}:\n{error}", file=sys.stderr)
        return 2
    total_lines = sum(len(s.lines) for s in config.sets.values())
    print(f"{len(config.sets)} sets, {total_lines} lines, {len(config.voices)} voices in {VOICE_FILE.name}; "
          f"voice {config.voice.id}")
    for warning in warnings:
        print(f"warning: {warning}", file=sys.stderr)
    if args.check:
        return 0
    try:
        if args.list:
            list_sets(config)
            return 0
        if args.install:
            install(config, select(config, [args.install[0]])[0], args.install[1], args.replace, args.allow_stale)
            print("Installed. Listen in the game, then commit public/voice/ (clips, CREDITS.md, manifest.json).")
            return 0
        if args.audition:
            return run_audition(config, args)
        return run_generation(config, select(config, [] if args.all else args.sets), args)
    except ScriptError as error:
        print(error, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
