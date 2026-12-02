# Music credits

The source for the music section of the in-app credits screen (PR 4.2 in
[plans/mobile-launch-tasks.md](plans/mobile-launch-tasks.md)). Voice clip credits are in
`public/voice/CREDITS.md`.

| File | Biome | Title | Artist | Source | Licence |
|---|---|---|---|---|---|
| `public/music.mp3` | Suburban | Isle Of Tiles | Ian Aisling | Uppbeat, https://uppbeat.io/c/ian-aisling | Uppbeat licence |
| `public/music-dubai.mp3` | Dubai | Tank Tank | Ian Aisling | Uppbeat, https://uppbeat.io/c/ian-aisling | Uppbeat licence |
| `public/music-austria.mp3` | Austria | Generated for this game | ElevenLabs (generated) | `scripts/audio/generate_music.py`, candidate `austria_c`, take 1 | ElevenLabs Terms of Service, generated on a paid plan, commercial use allowed (https://elevenlabs.io/terms-of-use) |
| `public/music-tokyo.mp3` | Tokyo | Generated for this game | ElevenLabs (generated) | `scripts/audio/generate_music.py`, candidate `tokyo_b`, take 1 | ElevenLabs Terms of Service, generated on a paid plan, commercial use allowed (https://elevenlabs.io/terms-of-use) |

Notes:

- The two Uppbeat tracks each have a licence code, which the owner holds. Uppbeat's credit format
  is `Music: '<title>' by <artist> on #Uppbeat <link>` followed by `License code: <code>`; the
  credits screen should follow whatever format the licence requires.
- The Suburban and Dubai files are the original recordings at full length, re-encoded at 128 kbps
  and level-matched to −14 LUFS so all four biomes play at the same volume. Nothing else was edited.
