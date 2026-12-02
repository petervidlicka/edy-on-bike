# Audio generation tools

Command-line tools that make the game's music and Edy's voice clips with the
[ElevenLabs](https://elevenlabs.io) API, so the audio has clean rights. Python 3.9+, standard
library only.

| Tool | Makes | Installs to |
|---|---|---|
| `generate_music.py` | One looping track per biome (about 150 s, instrumental, `mp3_44100_128`) | `public/music.mp3` (suburban), `public/music-dubai.mp3`, `public/music-austria.mp3`, `public/music-tokyo.mp3` |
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
credits per second, music and speech by their own rates). `--dry-run` shows what would be sent and
an estimate; `--list` and `--check` never send anything and need no key.

## Workflow

1. List: `python3 scripts/audio/generate_music.py --list`, or `generate_voice.py --list`.
2. Validate: `npm run audio:check` (both tools' `--check`; sends nothing).
3. Generate takes (asks for Touch ID, costs credits):
   - Music: `npm run audio:music -- tokyo_a tokyo_b`
   - Voice: `npm run audio:voice -- crash big-trick` (see "Voice" for the audition first)
4. Listen. Takes live in `scripts/audio_sources/` (git-ignored), never in `public/`:
   - `elevenlabs_music/<track>/take_NN.mp3`
   - `elevenlabs_voice/<set>/<line>_take_NN.mp3`, and `elevenlabs_voice/_audition/<voice>/`.
5. Install the chosen take:
   - Music: `python3 scripts/audio/generate_music.py --install tokyo_a 2`
   - Voice: `python3 scripts/audio/generate_voice.py --install crash ouch/2,oof/1`
6. Listen in the game, then commit the files in `public/`.

Unchanged lines are skipped on the next voice run (a fingerprint of prompt, mode, voice and
settings is kept next to the takes); `--force` regenerates. New takes move the old ones into
`previous/<time>/` so a take you liked is never lost.

## Music

Each biome has two candidate prompts (`<biome>_a`, `<biome>_b`) so directions can be compared.
Both share the biome's `reference_style` in the `BIOMES` table at the top of the script: the one
place to describe what the current track sounds like (genre, tempo, mood, instrumentation), so
the generated tracks match it. It is empty until filled in. A shared `STYLE` adds "instrumental,
loop-friendly, upbeat, family-friendly" to every prompt.

## Voice

`voice.json` lists every clip set from `public/voice/README.md`, its lines, target clip count,
takes per line and duration. Two modes, because it is not yet known which sounds better for the
character:

- `sfx` (default): Sound Effects API with a descriptive prompt. Good for wordless shouts.
- `speech`: text-to-speech reading the line's `text`. Needs the chosen voice's `voice_id`.
  The `voice_id` values in `voice.json` are placeholders (`REPLACE_WITH_VOICE_ID...`): pick voices
  in the ElevenLabs voice library, add them to the account if needed, and paste their ids.

Pick the voice first: `npm run audio:voice -- --audition` makes the same three lines for every
candidate kid voice (`--voices energetic_boy cool_older_kid` for some; `--mode speech` once ids
are filled in). Listen, then set `"voice"` in `voice.json` and generate the sets. Use `--mode
speech|sfx` to override a set's mode for one run.

On install, each clip is renumbered after the clips already in `public/voice/` (`--replace` to
start the set again), post-processed with ffmpeg as in `public/voice/README.md`, a row per clip
is added to `public/voice/CREDITS.md`, and `node scripts/voice-manifest.mjs` regenerates
`manifest.json`. Keep the folder under about 400 KB; the script warns when it is over.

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
