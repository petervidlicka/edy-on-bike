# Audio generation tools

Command-line tools that make the game's music and Edy's voice clips with the
[ElevenLabs](https://elevenlabs.io) API, so the audio has clean rights. Python 3.9+, standard
library only.

| Tool | Makes | Installs to |
|---|---|---|
| `generate_music.py` | One candidate set per biome (90 s, instrumental, `mp3_44100_128`) | `public/music.mp3` (suburban), `public/music-dubai.mp3`, `public/music-austria.mp3`, `public/music-tokyo.mp3` |
| `generate_voice.py` + `voice.json` | Edy's short voice clips (Edy is a kid) | `public/voice/<set>-<n>.mp3` |

This folder only holds tooling. Generated audio is installed and committed separately, after
listening.

## One-time setup

1. 1Password CLI: `brew install 1password-cli`, then turn on "Integrate with 1Password CLI" in the
   1Password app (Settings > Developer). The key itself is never in the repo: `.env.op` holds only
   an `op://...` reference and `scripts/with_keys.sh` fills it in for one command.
2. Optional but recommended, for voice clips: `brew install ffmpeg`. Without it, voice clips are
   installed exactly as the API returned them (not trimmed, normalised or reduced to mono 64 kbps)
   and the script warns; re-install with `--replace` after installing ffmpeg.

Each generation run asks for Touch ID and **spends ElevenLabs credits** (sound effects about 40
credits per second, speech about one per character, music at its own rate). Reading is free and
needs no key, but only when run directly: `npm run audio:list`, `npm run audio:check` and
`python3 scripts/audio/<tool>.py --list|--check|--dry-run` never trigger Touch ID, whereas
`npm run audio:music` and `npm run audio:voice` always go through 1Password, even for `--dry-run`
(use `python3` directly for dry runs). The voice `--dry-run` prints the request count and an
estimate; the music `--dry-run` prints the requests only (no credit estimate).

Safety rails, for both tools:
- Generation sends nothing until it has printed the paid request count (and for voice an estimate).
  Voice needs set names or `--all` and `--yes` above 1,500 credits (the full run is a few thousand
  credits: see `--dry-run --all`). Music needs `--yes` for more than 2 requests; its `--dry-run`
  prints requests and total seconds but no credit estimate. For several takes of one candidate use
  `--takes N` (`npm run audio:music -- suburban_a --takes 3 --yes`); naming a candidate twice is
  rejected.
- A bad key, no credits or an unknown voice id stops the run at once.
- Rate limits and errors before the request was sent are retried with backoff. A server error, or
  a network failure after the request was sent, is retried once and the log says a retry may be
  billed twice.
- A bare `npm run audio:voice` (or `audio:music`) still asks for Touch ID even though it only prints
  usage and sends nothing: use `npm run audio:list`, or run the script with `python3` directly, to
  avoid that.

## Workflow

1. List: `npm run audio:list` (no key, no Touch ID).
2. Validate: `npm run audio:check` (both tools' `--check`; sends nothing).
3. Generate takes (asks for Touch ID, costs credits):
   - Music: `npm run audio:music -- tokyo_a tokyo_b`
   - Voice: `npm run audio:voice -- crash big-trick` (see "Voice" for the audition first; a bare
     `audio:voice` sends nothing and prints usage)
4. Listen. Takes live in `scripts/audio_sources/` (git-ignored), never in `public/`:
   - `elevenlabs_music/<track>/take_NN.mp3`
   - `elevenlabs_voice/<set>/<line>_take_NN.mp3`, and `elevenlabs_voice/_audition/<voice>/`.
5. Install the chosen take (all or nothing: if any step fails, nothing in `public/` changes):
   - Music: `python3 scripts/audio/generate_music.py --install tokyo_a 2`
   - Voice: `python3 scripts/audio/generate_voice.py --install crash ouch/2,oof/1`
6. Listen in the game, then commit the files in `public/`.

Unchanged lines are skipped on the next voice run (a fingerprint of prompt, mode, voice and
settings is kept next to the takes); `--force` regenerates. New takes move the old ones into
`previous/<time>/` so a take you liked is never lost.

## Music

The prompts are owner-supplied, written from an analysis of the existing tracks' style (genre, tempo,
key, mood, instrumentation, and the arc of the first minute). They describe a style and never name
or ask to copy a specific song, artist or melody: the model invents the melody. Suburbs has one
candidate (`suburban_a`; take several). The other biomes have `<biome>_a` (the prompt as written) and
`<biome>_b` (the same plus one optional addition: a Middle Eastern accent for Dubai, a shared
"16-bit arcade synth lead and punchy drums" thread for Austria and Tokyo). Austria also has
`austria_c`: `austria_b` plus an après-ski mountain-hut flavour (a lively button accordion hook,
oom-pah accents, dulcimer, zither and cowbell) for a more traditional Austrian folk feel. A short shared suffix
(instrumental, no vocals, no spoken words) is added to each, and `force_instrumental` is set.

**Length: 90 s.** A biome lasts 60 s and each biome change restarts the incoming track from 0:00
(music also stops on a crash), so a track never plays past about a minute.

**Loudness.** The game plays all tracks at one fixed gain, so `--install` level-matches the take
with ffmpeg (two-pass `loudnorm`, -14 LUFS integrated, -1.5 dBTP, 128 kbps stereo 44.1 kHz MP3),
writing to a temporary file and renaming it into place. Without ffmpeg the take is copied as-is with
a warning that it is not level-matched; install it again after `brew install ffmpeg`.

**Tokyo and the game.** Tokyo installs to `public/music-tokyo.mp3`, but the game still loads
`/music-tokyo.m4a` (`musicTrack` in `game/environments/tokyo.ts`). The tool never edits game code, so
after installing Tokyo you still hear the old track until a later change points `musicTrack` at
`"/music-tokyo.mp3"` and `public/music-tokyo.m4a` is deleted. `--install` prints a prominent note
naming the exact file and line whenever the game's declared path (for suburban, also
`DEFAULT_TRACK` in `game/MusicPlayer.ts`) differs from the installed file, and `--list` and
`--check` show the same as an `info:` line.

Each take has a `take_NN.json` next to it recording its prompt, model, format and length.
`--install` shows it and refuses a take made from a different prompt or length (`--allow-stale`
overrides). Take numbers always continue after the highest existing one.

## Voice

`voice.json` lists every clip set from `public/voice/README.md`, its lines, target clip count,
takes per line and duration. Two modes, because it is not yet known which sounds better for the
character:

- `sfx` (default): Sound Effects API with a descriptive prompt. Good for wordless shouts.
- `speech`: text-to-speech reading the line's `text`. Needs the chosen voice's `voice_id`.
  The `voice_id` values in `voice.json` are placeholders (`REPLACE_WITH_VOICE_ID...`): pick voices
  in the ElevenLabs voice library, add them to the account if needed, and paste their ids.

The chosen voice is `cool_older_kid` (picked by ear). To compare voices again: `npm run audio:voice -- --audition` makes the same three lines for every
candidate kid voice (`--voices energetic_boy cool_older_kid` for some; `--mode speech` once ids
are filled in). Listen, then set `"voice"` in `voice.json` and generate the sets. Use `--mode
speech|sfx` to override a set's mode for one run. Audition clips are fingerprinted like the sets:
editing a voice description or an audition line regenerates them on the next run.

In `sfx` mode the model may not say exactly the words in `text`. Listen before installing: the
CREDITS rows quote that text. `--install` refuses takes made from settings that have since changed
in `voice.json` (including only the `text`), and takes made with a voice other than the active one,
so a set never mixes voices (`--allow-stale` overrides, and CREDITS then quotes the current text).

On install, each clip is renumbered after the clips already in `public/voice/` (`--replace` to
start the set again), post-processed with ffmpeg as in `public/voice/README.md`, a row per clip
is added to `public/voice/CREDITS.md`, and `manifest.json` is rewritten by the script itself (same
format as `scripts/voice-manifest.mjs`, no node needed). The install writes in a safe order and, if a
file write fails, says what state is left and how to recover. Keep the folder under about 400 KB; the script warns when it is over.

## Prompt rules (clean rights)

Prompts describe style, instruments, tempo and mood only. Never name an artist, band, song, film,
game or other existing work, and never write "in the style of X". Prompts match a style; they must
not ask for a copy of a specific melody or recording. Voice prompts describe a generic kid, never
a real person or character. Keep everything family-friendly: crash lines are comic "oof / ouch",
never real distress.

## Credits

Generated clips need no attribution, but `public/voice/CREDITS.md` gets one row each (source:
ElevenLabs, generated for this game; license: ElevenLabs Terms of Service, generated on a paid
plan, commercial use allowed, https://elevenlabs.io/terms-of-use). `--install` writes these rows.
For music, note in the commit message which candidate and take was installed.

## API references

Checked 2026-12-02: text-to-speech, sound generation, music compose and the models overview under
https://elevenlabs.io/docs/api-reference/ (details in each script's docstring). The key is read
only from the `ELEVENLABS_API_KEY` environment variable and is never written to disk or logged.
