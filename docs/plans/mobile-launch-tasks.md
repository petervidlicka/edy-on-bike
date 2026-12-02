# Mobile Launch — Task Breakdown & Orchestration

Companion to [mobile-launch-plan.md](mobile-launch-plan.md). That file says *what* ships in v1.0; this one splits it into small PRs, says who builds and reviews each, and records what the code review of the plan turned up.

**Status (2026-12-02):** Phase 1 in progress.

| PR | State |
|---|---|
| 1.1 Multiplayer jump button | Open: #94 |
| 1.2 HiDPI canvas | Open: #96 |
| 1.3 Virtual viewport | Building, stacked on 1.2 |
| 1.4 Audio generation tools | In review |
| 1.5 Generated music, 1.6 Voice clips | Waiting for 1.4 and the listening rounds |
| 1.7 iOS music routing | Building |
| 1.8 App icons | In review |
| Dependency security upgrade (added) | Open: #95 |

---

## 1. Review findings (plan vs. code)

Every "Problem" statement in the plan was checked against the code at `v0.2.0`. All are accurate. What the plan under-scopes or leaves open:

| Item | Finding | Consequence |
|---|---|---|
| 01 | A fixed virtual height is a **difficulty change on every device**, not only a sharpness fix. With `WORLD_HEIGHT = 540` and `PLAYER_X_RATIO = 0.2`, the distance from rider to right edge goes 675 → 935 world px on an 844×390 phone (+39 %), 1536 → 768 on a 1080p desktop (−50 %), 1093 → 576 on a 12.9" iPad (−47 %). Existing leaderboard scores were set under the old sightlines. | Split into a no-gameplay-change DPR PR and a separate viewport PR that needs a decision and a playtest. |
| 01 | "Clamped to sensible aspect bounds" doesn't say what fills the screen once clamped (pillarbox bars, or extra scenery that obstacles don't spawn into). | Decision needed before the viewport PR. |
| 01 | Sprite caches are fixed-resolution: `SPRITE_SCALE = 2` in `game/rendering/drawHelpers.ts`, and the Tokyo tower cache is 1×. Both blur once the canvas is scaled up by DPR × world scale. | Part of the DPR PR. |
| 01 | Ghost snapshots send height in raw pixels (`h: groundY - p.y`) and x as a ratio of canvas width, so ghosts are already inconsistent across screen sizes. | Becomes correct for free once all clients share world units; verify in the viewport PR. |
| 01 | Good news: the engine already funnels all sizing through `Engine.resize()` and passes `canvasW / canvasH / groundY` everywhere, and `Camera` takes them as parameters. | The change is contained; M is a fair size for each half. |
| 02 | "Existing audio tests" don't exist: there is no `MusicPlayer` test, and vitest runs in `node` with no DOM. | The PR must make the fade/duck logic testable (injectable audio backend) and add the tests. |
| 02 | The `decodeAudioData` route decodes a 2.5 min track to roughly 50 MB of PCM. Four tracks held at once is ~200 MB in a WKWebView. | Decode current + next only and release the rest, or use `MediaElementAudioSourceNode`. Needs a short spike on the iOS Simulator before the brief is final. |
| 02 | Tracks loop with a hard `audio.loop = true`, and generated music has no seamless loop point. But a biome lasts 60 s and each biome change restarts the incoming track from 0:00, so a track longer than a minute never reaches its end. | No loop crossfade needed; generate 90 s tracks. |
| 04 | Canvas `touchstart` jumps immediately today. A right-half swipe therefore jumps first (and burns the double jump mid-air) unless right-half taps wait for the gesture to resolve, which adds jump latency. | Decision needed: in Swipe/Both mode, does the right half still jump on tap? |
| 04 | `useStoredFlag` is boolean-only; a `D-Pad / Swipe / Both` setting needs a stored-enum variant. | Small extra hook in the swipe PR. |
| 05 | "First ramp approaching" and "first rideable approaching" are not `GameEvent`s. | One new event variant (or an engine-side hint trigger). |
| 06 | The voice system needs no code to take generated clips: each clip set (`crash-*`, `crash-faceplant-*`, `big-trick-*`, `clean-trick-*`, …) is picked up by file name. "Big trick" already fires on a standout trick, on a ×3+ chain link and when a ×3+ combo cashes in, which covers the cheers and chants. | 06 becomes a generation task, not a recording task. |
| 08 | Unlocks are derived from `bestScore` alone in `isSkinUnlocked`, `SkinPicker`, `UnlockProgress`, `useUnlockToast` and the multiplayer lobby. Challenge unlocks need persisted achievement state and touch all of those. New bikes also need new draw code or accepted recolours. | Score tiers are S; challenge unlocks are M and should reuse the missions tracker. Split. |
| 09 | `trickLanded` carries a display `label` string, not a trick id; matching missions on labels is brittle. Nothing tracks per-run stats (best combo, biomes reached) today. | Add a small pure run-stats accumulator first; missions, challenge unlocks and the run card all read it. |
| 10 | Joining needs a name and a skin, so `?room=` can pre-fill but not always auto-join. `useSearchParams` needs a Suspense boundary under static export. `@capacitor/share` is a new native plugin (`cap sync`, changes under `ios/` and `android/`). The link opens the website, not the installed app (no universal links). | S–M holds; note the app-link limitation as accepted for v1.0. |
| 11 | Sharing an image from the native app needs a file on disk (`@capacitor/filesystem`) as well as `@capacitor/share`. "Best combo / biome reached" needs the run-stats accumulator. | Depends on run stats and the share helper from 10. |
| 12 | Confirmed: every icon is a 512×512 JPEG with a `.png` name. The plan misses `app/icon.png` and `app/apple-icon.png`, which are the same. `public/splash-bg.png` is 3.2 MB and only used by the rotate overlay. | Add both to the icon PR; compress the splash background. |
| 13 | The Tokyo source file is named `PHENG - TOKYO DRIFT (EDIT).wav`, and the Austria one `austria - Delicate_Case_II_KLICKAUD.mp3` (KlickAud is a SoundCloud downloader). No music credits are recorded anywhere in the repo, so the origin of `music.mp3` and `music-dubai.mp3` is unknown too. | All four are regenerated (section 2, decision 1). |
| 14 | `NEXT_PUBLIC_MULTIPLAYER_HOST` is still commented out in `.env.capacitor`. Leaderboard and multiplayer names are user-generated text shown to others; stores ask how that is moderated. | Small config PR; confirm the existing name validation is enough for review. |

---

## 2. Generated audio (ElevenLabs, reusing the Prague Driver tools)

Music and Edy's voice are generated instead of licensed or recorded, with the scripts from `Prague Driver/PragueDriver/tools/audio/`. What was checked there:

| Script | API | What it does | Reuse here |
|---|---|---|---|
| `generate_music.py` | ElevenLabs Music, `POST /v1/music`, `music_v1`, `force_instrumental` | A dictionary of named prompts; each run saves a numbered take to a git-ignored folder; `--install <track> <take>` copies the chosen take over the game's file. Standard library only. | Near drop-in: new prompts and target paths. |
| `generate_sfx.py` + `sfx.json` | ElevenLabs Sound Effects, `POST /v1/sound-generation`, `eleven_text_to_sound_v3`, 0.5–30 s | Prompts in a JSON manifest, several takes per sound, skips sounds whose prompt hasn't changed, installs picked takes. | Trimmed port: the WAV loop chunk, Godot ignore file and level-matching to old files are Godot-specific and go. |
| `with_keys.sh` + `.env.op` | 1Password CLI (`op run`) | Fills `ELEVENLABS_API_KEY` for one command; the key never touches disk. | Copy as is; `.gitignore` needs a `!.env.op` exception. |

Prague Driver credits these as "ElevenLabs Terms of Service, generated on a paid plan (commercial use allowed)"; the same line goes into this game's credits.

**How it changes the work**

- **Music.** All four biome tracks are generated, Tokyo first. Requesting `mp3_44100_128` directly gives ~2.4 MB for 150 s, against up to 6 MB per track today, so no re-encode step. Prompts describe style only and never name an artist or a song, so the result is not a soundalike of the track it replaces.
- **Voice.** Rider crash noises (generic "oof / ouch" plus the faceplant, tree-hang and car-bonk variants) and celebration shouts ("yeehaa", cheers, chants for big tricks and combo cash-ins) are generated as short clips and installed under the existing clip-set names. Run start, revive, new best and biome lines follow the same route.
- **Consistency.** Edy should sound like one person. The first generation round produces a few candidate voices for the same three lines; the picked one is then used for every clip.
- **Each generation run needs Peter**: 1Password asks for Touch ID per command, the runs spend ElevenLabs credits, and the takes have to be listened to and picked. Agents prepare prompts and install the picks; they don't choose takes.
- **Music style reference.** The new tracks match the current ones in genre, tempo, mood and instrumentation, without copying a melody or recording. Peter's analysis and prompts are in `docs/music-elevenlabs-prompts.md` (2026-12-02); the generator uses those prompts verbatim.

  | Biome | Tempo, key | Style | Second candidate |
  |---|---|---|---|
  | Suburban | 108 BPM, C major | Retro arcade electro-funk / chiptune synth-pop | — |
  | Dubai | 100 BPM, A mixolydian | Swung chiptune electro-funk, glitch-hop swagger | Adds Middle Eastern melodic turns and darbuka accents |
  | Austria | 128 BPM, C minor | Driving melodic techno, winter electro-house | Adds the shared 16-bit arcade lead thread |
  | Tokyo | 128 BPM, C♯ minor | Neon tech-house / arcade bass-house, bell hook | Adds the shared 16-bit arcade lead thread |

  What the analysis changes in the work:
  - **Length 90 s, not 150 s.** A biome lasts 60 s and every biome change restarts the incoming track from 0:00, with music stopped on a crash, so no track plays past about a minute. Four 90 s tracks at 128 kbps are about 5.8 MB against ~19 MB today.
  - **Groove within 2–4 s.** The current Tokyo track spends 30 s on its intro and reaches its hook as the biome ends; the prompts ask for the hook up front.
  - **Level-matched.** The current tracks differ by about 10 dB and the game plays them at one fixed gain. Installed tracks are normalised to −14 LUFS (needs `ffmpeg`).
  - **No loop crossfade needed.** Because a track never reaches its end in play, PR 1.7 keeps a plain loop.
  - The optional tempo ramp across biomes (108 → 114 → 124 → 130) is not applied: each track keeps the tempo of the one it replaces.
- **Tooling.** `python3`, `op` and `afconvert` are already on this machine. `ffmpeg` is still wanted for trimming leading silence and loudness-normalising voice clips to MP3, as `public/voice/README.md` describes.

---

## 3. Decisions and inputs needed from Peter

1. **Music scope** — decided 2026-12-02: all four tracks are regenerated. The origin of `music.mp3`, `music-dubai.mp3` and the Austria track can't be established (Peter doesn't remember the library, and the files carry no title, artist or licence tags), so there is no licence to point to if a store or rights holder asks, and no way to know whether a credit is owed.
2. **Listening rounds**: pick the music takes, Edy's voice, then the clip takes. Blocks PRs 1.5 and 1.6. Decided 2026-12-02: Edy is a kid, so the audition compares kid voices; the new music should match the style of the current tracks (see "Music style reference" below).
3. **Icon artwork** — decided 2026-12-02: keep the original icon, upscaled. Three candidates rendered from the game's drawing code were shown on the "Edy on Bike — Screens & Assets" canvas and Peter preferred the original. PR 1.8 fills its baked-in white corners, upscales it to a full-bleed 1024 px PNG and derives every other size from that. The original artwork was generated by Peter with Gemini, so there is no third-party licence to clear.
4. **Viewport reference** — decided 2026-12-02: iPhone. The reference view is 844 × 390 world px (iPhone 12–14 landscape), so phones play exactly as they do today.
5. **Aspect behaviour** — orchestrator's default, open to change: every screen shows at least the reference view. Narrower screens (iPad, 16:9 desktop) keep the 844 px width and see more sky and ground, so the distance to the next obstacle is the same for everyone. Wider screens keep the 390 px height and see up to ~11 % further, capped at 2.4:1 with bars beyond that. Desktop gets visibly bigger and harder than today (it currently sees more than twice as far as a phone).
6. **Swipe vs. tap-to-jump** on the right half. Blocks PR 2.2 only.
7. **Unlocks**: how many new bikes, recolours or new art, and whether challenge unlocks are in v1.0. Blocks PRs 3.4 and 3.5.
8. **Setup**: which 1Password item holds the ElevenLabs key for this project (the Prague Driver one can be referenced), `brew install ffmpeg`, and the multiplayer host value for `.env.capacitor`.

---

## 4. Roles

| Role | Model | Does |
|---|---|---|
| Orchestrator | Fable 5.2 (main session) | Writes each brief, sequences work, runs spikes, verifies in the browser preview and iOS Simulator, opens PRs, reports. |
| Implementer | Sonnet 5.5, medium effort | One PR per brief, in its own worktree on `feature/<name>` or `fix/<name>` off `dev`. |
| Reviewer | Opus 5.5 | Independent review of every code diff. Gets the diff and the acceptance criteria, not the implementer's reasoning. |
| Small tasks | Haiku 5.5 | Mechanical changes with an exact brief: extractions, asset swaps, installing picked takes, manifest runs, docs. |

**Loop per PR:** brief → implement → `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build` → Opus review → fixes → orchestrator verifies behaviour → PR to `dev` → Peter playtests and merges.

**Rules for every brief:** branch off `dev`; commit as `Peter Vidlicka <peter@yolkstudio.com>` (Vercel blocks other authors); strict TypeScript, named exports, JSDoc on exports per `CLAUDE.md`; pure logic gets a `*.test.ts` next to it; no changes outside the listed files without saying so.

**Parallelism:** `Engine.ts` and `GameCanvas.tsx` are shared by most items, so PRs run in lanes by file ownership and at most one code PR per lane is open at a time. Asset-only PRs (generated audio, icons) don't hold a lane.

| Lane | Owns |
|---|---|
| A · Engine | `game/Engine.ts`, `game/Camera.ts`, `game/rendering/`, `game/events.ts` |
| B · Audio | `game/MusicPlayer.ts`, `game/SoundManager.ts`, `scripts/audio/`, `public/music*`, `public/voice/` |
| C · UI | `components/`, `hooks/`, `components/GameCanvas.tsx` |
| D · Multiplayer | `app/multiplayer/`, `components/Multiplayer*.tsx`, `lib/share.ts` |
| E · Assets & docs | `assets/`, icons, `app/privacy/`, `.env.capacitor`, `PLAN.md` |

---

## 5. PR breakdown

23 PRs. Size is the expected diff, not effort. "Opus" in the Review column means the full review loop; "check" means the orchestrator verifies the output directly.

### Phase 1 — Native blockers and generated audio

Three tracks run side by side: engine (1.1–1.3), audio (1.4–1.7) and icons (1.8). The audio track starts on day one because its listening rounds take calendar time.

| PR | Branch | Plan | Scope | Build | Review | Lane | Depends on |
|---|---|---|---|---|---|---|---|
| 1.1 | `fix/mp-jump-button` | 03 | Move `JumpButton` to `components/JumpButton.tsx`; render it in `MultiplayerGameCanvas`. | Haiku | Opus | C | — |
| 1.2 | `feature/hidpi-canvas` | 01a | Backing store at `css × min(dpr, 3)`, base transform before `Camera.apply()`, DPR-aware sprite and tower caches. No gameplay change. | Sonnet | Opus | A | — |
| 1.3 | `feature/virtual-viewport` | 01b | World sized from the 844 × 390 reference view (decisions 4–5), culling/spawn/ghosts in world units, tests for the sizing maths. | Sonnet | Opus | A | 1.2 |
| 1.4 | `chore/audio-generation-tools` | 06, 13 | Port the music and sound-effect generators to `scripts/audio/` with this game's prompts (`music` tracks, `voice.json` clip sets), `scripts/with_keys.sh`, `.env.op`, git-ignored takes folder, `npm run audio:*` scripts, a `--check` mode that sends nothing. Voice installs write `public/voice/<set>-<n>.mp3`, add the `CREDITS.md` row and rerun the manifest. | Sonnet | Opus | B | decision 8 |
| 1.5 | `chore/generated-music` | 13 | Generate 90 s takes for all four biomes from Peter's prompts; install his picks at 128 kbps, level-matched to −14 LUFS (`music.mp3`, `music-dubai.mp3`, `music-austria.mp3`, `music-tokyo.mp3`); update the Tokyo `musicTrack` path; remove `music-tokyo.m4a`; record credits. Can land one biome at a time, Tokyo first. | Haiku | check | B | 1.4, decision 2, `ffmpeg` |
| 1.6 | `chore/voice-clips` | 06 | Voice audition round, then generate and install the clip sets: crash (generic + three variants), big trick / combo cheers, clean trick, sketchy, run start, revive, new best, skin unlocked, biome lines. Folder stays under ~400 KB. | Haiku | check | B | 1.4, decision 2 |
| 1.7 | `fix/ios-music-web-audio` | 02 | Music through `GainNode`s on the shared `AudioContext`; ramps instead of `setInterval`; injectable backend with unit tests; same `setMuted/pause/resume/reset` behaviour. With 90 s tracks, decoding the current and next track costs about 30 MB each, which makes the `AudioBufferSourceNode` route practical. | Sonnet | Opus | B | 1.5, Simulator spike |
| 1.8 | `chore/app-icons` | 12 | `scripts/icons/prepare-original.mjs` turns the original 512 px icon into a full-bleed 1024 px PNG (corner fill, upscale) and derives the Android adaptive layers, 2732 px splash, `app/icon.png`, `app/apple-icon.png` and the `public/` icons; run `cap:assets`; verify real PNGs; compress `splash-bg.png`. | Sonnet | Opus (script), check (assets) | E | — |

Phase gate: TestFlight / Play internal build from `dev`; check sharpness, crossfade, voice ducking, multiplayer jump on real phones.

### Phase 2 — First five minutes

| PR | Branch | Plan | Scope | Build | Review | Lane | Depends on |
|---|---|---|---|---|---|---|---|
| 2.1 | `feature/compact-dpad` | 04.1 | Smaller, more translucent D-pad under 450 px viewport height; targets stay ≥ 44 pt. | Haiku | Opus | C | 1.1 |
| 2.2 | `feature/swipe-tricks` | 04.2–3 | Pure swipe recogniser with tests, stored-enum control setting, toggle in the pause menu. | Sonnet | Opus | C | 2.1, decision 6 |
| 2.3 | `feature/onboarding-hints` | 05 | New start-screen subtitle; three once-per-install hints; one new approach event. | Sonnet | Opus | A + C | 1.3 |
| 2.4 | `feature/trick-sfx` | 07 (sound) | Ramp whoosh, flip swoosh, landing thump, sketchy scrape. Synthesised in `SoundManager` like the existing effects; a sound that doesn't read well synthesised can be generated with the 1.4 tools instead. | Sonnet | Opus | B | 1.7 |
| 2.5 | `feature/dust-puffs` | 07 (visual) | Pooled dust puffs on takeoff and landing. | Sonnet | Opus | A | 2.3 |

Phase gate: playtest build; first-run experience on a clean install.

### Phase 3 — Retention & sharing

| PR | Branch | Plan | Scope | Build | Review | Lane | Depends on |
|---|---|---|---|---|---|---|---|
| 3.1 | `feature/run-stats` | groundwork | Pure per-run stats from `GameEvent`s (best combo, biomes reached, tricks by id, grinds, revives); add a trick id to `trickLanded`. Tests. | Sonnet | Opus | A | 2.5 |
| 3.2 | `feature/missions-core` | 09.1–2 | `game/Missions.ts`: pool of ~25, three active slots, progress evaluation, `localStorage` persistence, unranked runs excluded. Tests. | Sonnet | Opus | A | 3.1 |
| 3.3 | `feature/missions-ui` | 09.3 | Completion toast, mission slots on Pause and Game Over, wiring in `GameCanvas`. | Sonnet | Opus | C | 3.2, 2.2 |
| 3.4 | `feature/unlock-tiers` | 08.1 | Higher score milestones and new bikes. | Sonnet | Opus | C | decision 7 |
| 3.5 | `feature/challenge-unlocks` | 08.2 | Non-score unlocks on top of persisted run stats; updates every unlock consumer. Candidate to defer to v1.1. | Sonnet | Opus | C | 3.2, 3.4 |
| 3.6 | `feature/invite-links` | 10 | `lib/share.ts` (`@capacitor/share` → `navigator.share` → clipboard), `?room=` pre-fill, Share Invite button. | Sonnet | Opus | D | — |
| 3.7 | `feature/run-card` | 11 | Offscreen-canvas run card and Share button on Game Over. Candidate to defer to v1.1. | Sonnet | Opus | C + D | 3.1, 3.6 |

Phase gate: playtest build; missions over several runs; invite link web → web and app → web.

### Phase 4 — Store

| PR | Branch | Plan | Scope | Build | Review | Lane | Depends on |
|---|---|---|---|---|---|---|---|
| 4.1 | `feature/privacy-page` | 14 | Static `/privacy` route describing what the leaderboard and multiplayer store. Text approved by Peter. | Haiku | check | E | — |
| 4.2 | `feature/credits-modal` | 13.3 | About / Credits modal from the start screen: music and voice credits (ElevenLabs lines from 1.5 and 1.6), controls, privacy link. | Sonnet | Opus | C | 4.1, 1.5, 1.6 |
| 4.3 | `chore/release-1.0` | 14 | Multiplayer host in `.env.capacitor`, version 1.0.0, `PLAN.md` and plan docs updated. | Haiku | check | E | all |

Manual, with Peter: store screenshots and preview clip (the orchestrator can capture Simulator screenshots), TestFlight and Play internal test, store listings, removing the two untracked source audio files from the main checkout.

---

## 6. Suggested approach

1. **Open three tracks on day one.** PRs 1.1, 1.2 and 1.4 need no design decisions and sit in different lanes. 1.4 goes first in the audio lane so the first listening round can happen while the engine work is in review.
2. **Run Phase 1 as the pilot.** Use its first PRs to tune the brief format and review loop before the larger ones.
3. **One phase at a time, with a device build at each gate.** Later phases build on `Engine.ts` changes from earlier ones, and each gate is a point where scope can be cut.
4. **Minimum shippable v1.0** if time runs short: Phase 1, PRs 2.1, 2.3, 3.6 and Phase 4. Missions, swipe, challenge unlocks and the run card can follow in v1.1 without rework.
