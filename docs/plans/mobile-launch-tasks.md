# Mobile Launch — Task Breakdown & Orchestration

Companion to [mobile-launch-plan.md](mobile-launch-plan.md). That file says *what* ships in v1.0; this one splits it into small PRs, says who builds and reviews each, and records what the code review of the plan turned up.

**Status (2026-12-03):** All v1.0 feature PRs across Phases 1–4 are merged into `dev` (#94–#119). Remaining 14 voice sets are **parked** for post-v1.0, and challenge-based unlocks (3.5) are **deferred** to v1.1. What remains before public launch: real-device testing (including haptics tuning/polish for v1.0), final release config (`4.3`), and store submissions — see [section 7](#7-pre-launch-checklist--handoff).

| PR | State |
|---|---|
| 1.1 Multiplayer jump button | Merged: #94 |
| 1.2 HiDPI canvas | Merged: #96 |
| 1.3 Virtual viewport | Merged: #100 |
| 1.4 Audio generation tools | Merged: #99 |
| 1.5 Generated music | Merged: #106 (new Austria `austria_c` & Tokyo `tokyo_b`; Suburban & Dubai kept; all 4 balanced to −14.4 LUFS) |
| 1.6 Voice clips | First batch merged: #103 (crash, big trick, big air; voice `cool_older_kid`). Remaining 14 sets **parked** for post-v1.0. |
| 1.7 iOS music routing | Merged: #101 |
| 1.8 App icons | Merged: #98 |
| 1.9 Big-air voice line (added) | Merged: #104 |
| Dependency security upgrade (added) | Merged: #95 |
| 2.1 Compact D-pad | Merged: #102 |
| 2.2 Swipe tricks | Merged: #112 |
| 2.3 Onboarding hints | Merged: #109 |
| 2.4 Trick SFX | Merged: #110 |
| 2.5 Dust puffs | Merged: #115 |
| 3.1 Run stats | Merged: #111 |
| 3.2 Missions core | Merged: #113 |
| 3.3 Missions UI | Merged: #117 |
| 3.4 Unlock tiers | Merged: #119 (Sunset Cruiser 1500, Glacier 2500) |
| 3.5 Challenge unlocks | Deferred to v1.1 |
| 3.6 Invite links | Merged: #108 |
| 3.7 Run card (web + native image) | Merged: #116 (card & web share), #118 (native image via `@capacitor/filesystem`) |
| 4.1 Privacy page | Merged: #107; contact filled in, public copy at `https://edyonbike.com/privacy` |
| 4.2 Credits modal | Merged: #114 |
| Haptics v1.0 polish | Wired on `dev` (landings, big air, crashes, revives, new best, bike unlocks, mission completions); verify Taptic Engine / Android feel on device |
| 4.3 `chore/release-1.0` | **Remaining** (multiplayer host in `.env.capacitor`, `package.json` `1.0.0`, Worker deploy) |
| Device QA & store submission | **Remaining** (see [dev-test-checklist.md](dev-test-checklist.md) and [docs/store/publishing.md](../store/publishing.md) Stages 4–5) |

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
| 13 | The repo records no credits for the four music tracks, and the app needs a credits list before store distribution. | Austria and Tokyo are replaced with generated tracks; Suburban and Dubai keep their current tracks with their credit lines (section 3, decision 1). Every track ships with a credit line. |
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

- **Music.** The Austria and Tokyo tracks are generated; Suburban and Dubai keep their current tracks (decision 1, revised). Requesting `mp3_44100_128` directly gives ~1.4 MB for a 90 s track, against up to 6 MB per track today. Prompts describe style only and never name an artist or a song, so the result is not a soundalike of the track it replaces. The tool still holds prompts for all four biomes (`suburban_a`, `dubai_a/b`); one Suburban take was generated as a price and style test and is not used.
- **Voice.** Rider crash noises (generic "oof / ouch" plus the faceplant, tree-hang and car-bonk variants) and celebration shouts ("yeehaa", cheers, chants for big tricks and combo cash-ins) are generated as short clips and installed under the existing clip-set names. Run start, revive, new best and biome lines follow the same route.
- **Consistency.** Edy should sound like one person. The first generation round produces a few candidate voices for the same three lines; the picked one is then used for every clip.
- **Each generation run needs Peter**: 1Password asks for Touch ID per command, the runs spend ElevenLabs credits, and the takes have to be listened to and picked. Agents prepare prompts and install the picks; they don't choose takes. In practice Peter runs each paid command in his own terminal (an agent's attempt to run one is refused by the app's safety check); agents do the free steps around it: `--dry-run`, measuring the takes, building a listening page, `--install`.
- **Voice, as decided.** The audition compared four kid voices; Peter picked `cool_older_kid` (set in `scripts/audio/voice.json`). Sound-effects mode is used for every line so far. A new `big-air` set was added for very high jumps (PR 1.9).
- **Music style reference.** The new tracks match the current ones in genre, tempo, mood and instrumentation, without copying a melody or recording. The prompts come from Peter's analysis of the current tracks (2026-12-02) and live in `scripts/audio/generate_music.py`, which uses them verbatim.

  | Biome | Tempo, key | Style | Second candidate |
  |---|---|---|---|
  | Suburban | 108 BPM, C major | Retro arcade electro-funk / chiptune synth-pop | — |
  | Dubai | 100 BPM, A mixolydian | Swung chiptune electro-funk, glitch-hop swagger | Adds Middle Eastern melodic turns and darbuka accents |
  | Austria | 128 BPM, C minor | Driving melodic techno, winter electro-house | Adds the shared 16-bit arcade lead thread |
  | Tokyo | 128 BPM, C♯ minor | Neon tech-house / arcade bass-house, bell hook | Adds the shared 16-bit arcade lead thread |

  What the analysis changes in the work:
  - **Length 90 s, not 150 s.** A biome lasts 60 s and every biome change restarts the incoming track from 0:00, with music stopped on a crash, so no track plays past about a minute. A 90 s track at 128 kbps is about 1.4 MB. The two kept tracks are re-encoded at 128 kbps at full length (about 2.4 MB each), so the music totals about 7.3 MB against ~19 MB before.
  - **Groove within 2–4 s.** The current Tokyo track spends 30 s on its intro and reaches its hook as the biome ends; the prompts ask for the hook up front.
  - **Level-matched.** The current tracks differ by about 10 dB and the game plays them at one fixed gain. Installed tracks are normalised to −14 LUFS (needs `ffmpeg`). The two kept tracks measured about −11 LUFS and are normalised to the same target in PR 1.5.
  - **No loop crossfade needed.** Because a track never reaches its end in play, PR 1.7 keeps a plain loop.
  - The optional tempo ramp across biomes (108 → 114 → 124 → 130) is not applied: each track keeps the tempo of the one it replaces.
- **Tooling.** `python3`, `op` and `ffmpeg` are installed. `scripts/audio/README.md` is the reference for both tools.

---

## 3. Decisions and inputs needed from Peter

1. **Music scope** — settled 2026-12-02 (#106): Suburban and Dubai keep their current tracks with Uppbeat credit lines (`docs/music-credits.md`); Austria (`austria_c`) and Tokyo (`tokyo_b`) were regenerated with ElevenLabs.
2. **Listening rounds & voice scope** — settled 2026-12-03: voice `cool_older_kid` picked; 11 clips installed for `crash`, `big-trick`, and `big-air` (#103, #104). The remaining 14 voice sets are **parked for post-v1.0** (existing takes remain backed up in git-ignored `scripts/audio_sources/`).
3. **Icon artwork** — settled 2026-12-02 (#98): kept the original Gemini-generated icon, filled its baked-in white corners, upscaled to a full-bleed 1024 px PNG, and derived every other size from that.
4. **Viewport reference** — settled 2026-12-02 (#100): iPhone landscape reference view (844 × 390 world px).
5. **Aspect behaviour** — built in #100, open to tuning after playtest: narrower screens keep 844 px width and see more sky/ground; wider screens keep 390 px height and cap at 2.4:1 with bars beyond that.
6. **Swipe vs. tap-to-jump on the right half** — settled & shipped (#112): D-Pad stays the default (`D-Pad` / `Swipe` / `Both` toggle in Pause). In Swipe/Both modes, right-half touches resolve tap vs. swipe cleanly while left-half touches still jump on `touchstart`.
7. **Unlocks** — settled & shipped (#119): added 2 recolours — Sunset Cruiser (`1500`) and Glacier (`2500`). Challenge-based unlocks (`3.5`) deferred to v1.1.
8. **Release config (open)** — needed for `4.3`: the deployed Cloudflare Worker hostname for `NEXT_PUBLIC_MULTIPLAYER_HOST` in `.env.capacitor`, and the real contact email for `app/privacy/page.tsx`.
9. **Big-air line** — shipped in #104 (80% chance, zoom ≤ 0.85); tune during real-device playtest.
10. **iOS silent switch (open)** — `game/audioSession.ts` currently uses `"playback"` (audible on silent). Decide during real-iPhone testing whether to keep `"playback"` or switch to `"ambient"`.
11. **Haptics in v1.0** — wired for trick landings, big air launches, crashes, revives, new personal bests, bike unlocks, and mission completions (`lib/haptics.ts`, `hooks/useHapticFeedback.ts`, `hooks/useMissions.ts`). Tune strengths on a real iPhone (Taptic Engine) and Android phone during device QA.

---

## 4. Roles

| Role | Model | Does |
|---|---|---|
| Orchestrator | Fable 5.2 (main session) | Writes each brief, sequences work, runs spikes, verifies in the browser preview and iOS Simulator, opens PRs, reports. |
| Implementer | Sonnet 5.5, medium effort | One PR per brief, in its own worktree on `feature/<name>` or `fix/<name>` off `dev`. |
| Reviewer | Opus 5.5 | Independent review of every code diff. Gets the diff and the acceptance criteria, not the implementer's reasoning. |
| Small tasks | Haiku 5.5 | Mechanical changes with an exact brief: extractions, asset swaps, installing picked takes, manifest runs, docs. |

**Loop per PR:** brief → implement → `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build` → Opus review → fixes → orchestrator verifies behaviour → PR to `dev` → Peter playtests and merges.

**Rules for every brief:** branch off `dev`; commit with the repo owner's Git identity (Vercel blocks other authors); strict TypeScript, named exports, JSDoc on exports per `CLAUDE.md`; pure logic gets a `*.test.ts` next to it; no changes outside the listed files without saying so.

**Parallelism:** `Engine.ts` and `GameCanvas.tsx` are shared by most items, so PRs run in lanes by file ownership and at most one code PR per lane is open at a time. Asset-only PRs (generated audio, icons) don't hold a lane.

| Lane | Owns |
|---|---|
| A · Engine | `game/Engine.ts`, `game/Camera.ts`, `game/rendering/`, `game/events.ts` |
| B · Audio | `game/MusicPlayer.ts`, `game/SoundManager.ts`, `scripts/audio/`, `public/music*`, `public/voice/` |
| C · UI | `components/`, `hooks/`, `components/GameCanvas.tsx` |
| D · Multiplayer | `app/multiplayer/`, `components/Multiplayer*.tsx`, `lib/share.ts` |
| E · Assets & docs | `assets/`, icons, `app/privacy/`, `.env.capacitor`, `docs/store/publishing.md` |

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
| 1.5 | `chore/generated-music` | 13 | Generate 90 s takes for Austria and Tokyo from Peter's prompts (two candidates each); install his picks at 128 kbps, level-matched to −14 LUFS (`music-austria.mp3`, `music-tokyo.mp3`); point the Tokyo `musicTrack` in `game/environments/tokyo.ts` at `/music-tokyo.mp3` and remove `music-tokyo.m4a`. Level-match the kept Suburban and Dubai tracks to −14 LUFS at 128 kbps, full length. Credit lines go into PR 4.2. | Haiku | check | B | decisions 1–2 |
| 1.6 | `feature/edy-voice-clips` (#103), then one branch per later batch | 06 | Generate and install the clip sets in the picked voice. Done in #103: crash, big trick, big air. Remaining 14 sets: clean trick, sketchy, run start, revive, new best, skin unlocked, grind, the three crash variants, the four biome lines. Folder stays under ~400 KB (about 103 KB so far). | Haiku | check | B | decision 2 |
| 1.7 | `fix/ios-music-web-audio` | 02 | Music through `GainNode`s on the shared `AudioContext`; ramps instead of `setInterval`; injectable backend with unit tests; same `setMuted/pause/resume/reset` behaviour. With 90 s tracks, decoding the current and next track costs about 30 MB each, which makes the `AudioBufferSourceNode` route practical. | Sonnet | Opus | B | 1.5, Simulator spike |
| 1.8 | `chore/app-icons` | 12 | `scripts/icons/prepare-original.mjs` turns the original 512 px icon into a full-bleed 1024 px PNG (corner fill, upscale) and derives the Android adaptive layers, 2732 px splash, `app/icon.png`, `app/apple-icon.png` and the `public/` icons; run `cap:assets`; verify real PNGs; compress `splash-bg.png`. | Sonnet | Opus (script), check (assets) | E | — |
| 1.9 | `feature/big-air-voice-line` (#104) | added | `bigAir` game event fired once per jump when the camera's zoom target drops to 0.85 or below; `bigAir` voice event (80 %, priority 45, never held and said late); clips come from 1.6. | Sonnet | Opus | A + B | — |

Phase gate: TestFlight / Play internal build from `dev`; check sharpness, crossfade, voice ducking, multiplayer jump on real phones. The per-PR checklists are in the "Not verified" sections of #96, #98, #100 and #101.

### Phase 2 — First five minutes (all merged to `dev`)

| PR | Branch | Plan | Scope | Build | Review | Lane | Status |
|---|---|---|---|---|---|---|---|
| 2.1 | `feature/compact-dpad` | 04.1 | Smaller, more translucent D-pad under 450 px viewport height; targets stay ≥ 44 pt. | Haiku | Opus | C | **Merged: #102** |
| 2.2 | `feature/swipe-tricks` | 04.2–3 | Pure swipe recogniser with tests, stored-enum control setting, toggle in the pause menu. | Sonnet | Opus | C | **Merged: #112** |
| 2.3 | `feature/onboarding-hints` | 05 | New start-screen subtitle; three once-per-install hints; one new approach event. | Sonnet | Opus | A + C | **Merged: #109** |
| 2.4 | `feature/trick-sfx` | 07 (sound) | Ramp whoosh, flip swoosh, landing thump, sketchy scrape synthesised in `SoundManager`. | Sonnet | Opus | B | **Merged: #110** |
| 2.5 | `feature/dust-puffs` | 07 (visual) | Pooled dust puffs on takeoff and landing. | Sonnet | Opus | A | **Merged: #115** |

### Phase 3 — Retention & sharing (all v1.0 items merged to `dev`)

| PR | Branch | Plan | Scope | Build | Review | Lane | Status |
|---|---|---|---|---|---|---|---|
| 3.1 | `feature/run-stats` | groundwork | Pure per-run stats from `GameEvent`s (best combo, biomes reached, tricks by id, grinds, revives); add a trick id to `trickLanded`. Tests. | Sonnet | Opus | A | **Merged: #111** |
| 3.2 | `feature/missions-core` | 09.1–2 | `game/Missions.ts`: pool of ~25, three active slots, progress evaluation, `localStorage` persistence, unranked runs excluded. Tests. | Sonnet | Opus | A | **Merged: #113** |
| 3.3 | `feature/missions-ui` | 09.3 | Completion toast, mission slots on Pause and Game Over, wiring in `GameCanvas`. | Sonnet | Opus | C | **Merged: #117** |
| 3.4 | `feature/unlock-tiers` | 08.1 | Higher score milestones and 2 new bikes (Sunset Cruiser 1500, Glacier 2500) + bike picker scroll/fades. | Sonnet | Opus | C | **Merged: #119** |
| 3.5 | `feature/challenge-unlocks` | 08.2 | Non-score unlocks on top of persisted run stats; updates every unlock consumer. | Sonnet | Opus | C | **Deferred to v1.1** |
| 3.6 | `feature/invite-links` | 10 | `lib/share.ts` (`@capacitor/share` → `navigator.share` → clipboard), `?room=` pre-fill, Share Invite button. | Sonnet | Opus | D | **Merged: #108** |
| 3.7a | `feature/run-card` | 11 | Offscreen-canvas run card and Share button on Game Over (web file share / download). | Sonnet | Opus | C + D | **Merged: #116** |
| 3.7b | `feature/run-card-native-image` | 11 | Native image sharing from Capacitor apps via `@capacitor/filesystem` + `@capacitor/share`. | Sonnet | Opus | C + D | **Merged: #118** |

### Phase 4 — Store & launch

| PR | Branch | Plan | Scope | Build | Review | Lane | Status |
|---|---|---|---|---|---|---|---|
| 4.1 | `feature/privacy-page` | 14 | Static `/privacy` route describing what the leaderboard and multiplayer store. | Haiku | check | E | **Merged: #107** (contact placeholder remains) |
| 4.2 | `feature/credits-modal` | 13.3 | About / Credits modal from the start screen: music credits, voice credits, controls, privacy link. | Sonnet | Opus | C | **Merged: #114** |
| 4.3 | `chore/release-1.0` | 14 | Multiplayer host in `.env.capacitor`, real contact in `app/privacy/page.tsx`, `package.json` `1.0.0`, any device-QA fixes, final docs. | — | check | E | **Remaining** |

Manual, with Peter: real-device testing pass (see [dev-test-checklist.md](dev-test-checklist.md)), deploy `party/` Worker (required for the new bike IDs from #119), store screenshots and preview clip, TestFlight and Play internal test, store listings. (Untracked raw audio files have been removed from the local checkout.)

---

## 6. Suggested approach

1. **Open three tracks on day one.** PRs 1.1, 1.2 and 1.4 need no design decisions and sit in different lanes. 1.4 goes first in the audio lane so the first listening round can happen while the engine work is in review.
2. **Run Phase 1 as the pilot.** Use its first PRs to tune the brief format and review loop before the larger ones.
3. **One phase at a time, with a device build at each gate.** Later phases build on `Engine.ts` changes from earlier ones, and each gate is a point where scope can be cut.
4. **Minimum shippable v1.0** if time runs short: Phase 1, PRs 2.1, 2.3, 3.6 and Phase 4. Missions, swipe, challenge unlocks and the run card can follow in v1.1 without rework.

---

## 7. Pre-launch checklist & handoff

Updated 2026-12-03 once all v1.0 feature PRs (#94–#119) had merged into `dev`.

### Where things are

- **`dev` is feature-complete for v1.0** (`tsc`, `eslint`, 57 test files / 720 tests, `party` typecheck, web build, Capacitor static export at 15 MB, and `npm audit --omit=dev` with 0 prod advisories all pass).
- **Parked / deferred:** the remaining 14 voice clip sets (`1.6`) are parked for post-v1.0 (existing ElevenLabs takes remain in git-ignored `scripts/audio_sources/`), and challenge-based unlocks (`3.5`) are deferred to v1.1.
- **Not done yet:** real-device verification on iPhone and Android (see [dev-test-checklist.md](dev-test-checklist.md)) and the final `4.3` release-config PR.

### Must-do before public launch (PR 4.3 + deploy)

1. **Privacy policy contact:** replace `"Contact details to be confirmed before release."` in `app/privacy/page.tsx` and update `LAST_UPDATED`.
2. **Multiplayer host & Worker deploy:** uncomment and set `NEXT_PUBLIC_MULTIPLAYER_HOST` in `.env.capacitor` before `npm run build:mobile`, and deploy `party/` so the Worker knows the new bike IDs (`sunset`, `glacier` from #119). Confirm Vercel has `NEXT_PUBLIC_MULTIPLAYER_HOST` and Upstash Redis env vars set.
3. **Version & iOS/Android store metadata:** bump `package.json` to `1.0.0`, verify iOS Privacy Manifest (`PrivacyInfo.xcprivacy`) on archive/upload, and configure Xcode signing + Android release keystore signing in `android/app/build.gradle` (`ITSAppUsesNonExemptEncryption = false` is already set in `Info.plist`).
4. **Haptics in v1.0:** wired across trick landings, big air launches, crashes, revives, new personal bests, bike unlocks, and mission completions (`lib/haptics.ts`, `hooks/useHapticFeedback.ts`, `hooks/useMissions.ts`). Verify Taptic Engine / Android vibration feel and toggle persistence on real devices during QA.

### Real-device testing & open tuning calls

- Run through [dev-test-checklist.md](dev-test-checklist.md) on a real iPhone and Android phone (including haptics and Android SDK 36 edge-to-edge / status bar appearance in landscape).
- Settle the tuning decisions from the playtest:
  - Decision 10: iOS silent switch (`"playback"` vs `"ambient"` in `game/audioSession.ts`).
  - Whether `SoundManager` needs an output limiter (#110) and whether `bigAir` chance/threshold (#104), dust puffs, or swipe thresholds need tweaking.
  - Whether Android's hardware back button on `/privacy` closing the app (#114) should be fixed for v1.0.
  - Whether to bump the multiplayer protocol version at launch so old and new viewport layouts aren't matched together (#100).
  - Post-launch cleanup: re-enable `turbopackFileSystemCacheForBuild` in `next.config.ts` after `main` deploys on Next 16.4+.

### Architecture invariants to keep intact during release fixes

- **Rendering:** backing store is `css × min(dpr, 3)` with a pixel budget (`game/rendering/resolution.ts`, `game/rendering/worldView.ts`); draw code works in world units (844 × 390 reference view) and must not call `setTransform` or read CSS pixels for gameplay.
- **Music:** `MusicPlayer` routes through Web Audio `GainNode`s on the shared `AudioContext` (unlocked on user gestures via `Engine.unlockAudio()`); do not use `HTMLAudioElement.volume` fades.
- **Voice & events:** clips come from `public/voice/manifest.json`; `GameEvent` is the single channel for haptics, voice, hints, toasts, and stats.
- **Public repository:** commit messages, PR text, and docs are world-readable; keep account details out.
- **Dependencies:** 9 advisories remain in dev-only tooling (`sharp` 0.32, `glob`, `tar`, `tinypool`); 0 production advisories.
