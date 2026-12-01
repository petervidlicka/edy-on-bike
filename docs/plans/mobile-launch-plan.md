# Mobile Launch & Growth Build Plan (v1.0)

**Goal:** Take Edy on Bike from `v0.2.0` (4 looping biomes, combos, grinds, funny crashes, haptics, gamepad support, Quick Play multiplayer) to a polished, free-to-play iOS App Store & Google Play `v1.0` launch with zero ads and zero IAP.

This plan complements [PLAN.md](../../PLAN.md) (Capacitor packaging & store submission steps) and builds on the completed [Fun & QoL roadmap](README.md). Each item is scoped to fit one PR off `dev`.

---

## Summary Table

| # | Item | Phase | Size | Primary Files |
|---|---|---|---|---|
| 01 | HiDPI (`devicePixelRatio`) + virtual viewport scaling | 1 · Mobile Blockers | M | `game/Engine.ts`, `game/Camera.ts` |
| 02 | iOS Web Audio music routing (fix crossfade & ducking) | 1 · Mobile Blockers | S–M | `game/MusicPlayer.ts`, `game/SoundManager.ts` |
| 03 | Multiplayer mobile Jump button parity | 1 · Mobile Blockers | XS | `components/HUD.tsx`, `components/MultiplayerGameCanvas.tsx` |
| 04 | Compact Trick D-pad & optional right-half swipe gestures | 2 · Ergonomics & Juice | M | `components/TrickDpad.tsx`, `hooks/useEngineInput.ts` |
| 05 | First-run onboarding & diegetic mechanic prompts | 2 · Ergonomics & Juice | S | `components/StartScreen.tsx`, `game/Engine.ts` |
| 06 | Record & bundle Edy's voice clips | 2 · Ergonomics & Juice | S | `public/voice/`, `scripts/voice-manifest.mjs` |
| 07 | Extra landing, ramp & trick sensory juice | 2 · Ergonomics & Juice | S | `game/SoundManager.ts`, `game/rendering/` |
| 08 | Progression tuning & challenge-based bike unlocks | 3 · Retention & Sharing | S | `game/skins.ts`, `components/UnlockProgress.tsx` |
| 09 | 3-slot local mini-missions | 3 · Retention & Sharing | M | `game/Missions.ts` (new), `components/HUD.tsx`, `components/GameOverScreen.tsx` |
| 10 | Shareable multiplayer invite links (`?room=CODE`) | 3 · Retention & Sharing | S–M | `app/multiplayer/page.tsx`, `components/MultiplayerLobby.tsx` |
| 11 | Shareable run card on Game Over | 3 · Retention & Sharing | S | `components/GameOverScreen.tsx`, `game/rendering/` |
| 12 | True 1024×1024 full-bleed PNG icon & splash assets | 4 · Store & Launch | S | `assets/`, `public/`, `capacitor.config.ts` |
| 13 | Music licensing audit, compression & Credits modal | 4 · Store & Launch | S | `public/music*`, `components/StartScreen.tsx` |
| 14 | Privacy policy, store media, TestFlight & Play Internal Test | 4 · Store & Launch | S | Hosted URL + App Store Connect / Play Console |

---

## Phase 1 — Mobile Engine & iOS Audio Blockers

Fix these before cutting any App Store or Play Store release build.

### 01 · HiDPI (`devicePixelRatio`) + Virtual Viewport Scaling
* **Problem:** `Engine.resize()` currently sizes the canvas to raw CSS pixels (`canvas.width = w; canvas.height = h`) and runs world geometry in screen pixels. On 2×–3× Retina displays the canvas renders softly, and desktop players (~1920px wide) get more than double the obstacle sightline of phone players (~844×390px) — creating inconsistent difficulty and unfair cross-device multiplayer.
* **Plan:**
  1. Introduce a fixed virtual world height (e.g. `WORLD_HEIGHT = 540`) and derive `worldWidth = Math.round(WORLD_HEIGHT * (cssW / cssH))` (clamped to sensible aspect bounds so ultra-wide monitors don't gain excessive reaction time).
  2. Set backing store size to `Math.round(cssW * dpr) × Math.round(cssH * dpr)` with `dpr = Math.min(window.devicePixelRatio || 1, 3)`, and apply a base world-to-device transform before `Camera.apply()`.
  3. Verify `Camera.toScreen()`, `getViewBounds()`, obstacle culling, and ghost rendering use virtual world coordinates cleanly.
* **Perf note:** Re-verify cached offscreen sprites in `game/rendering/` render at crisp DPR scale without per-frame reallocations.

### 02 · iOS Web Audio Music Routing
* **Problem:** `game/MusicPlayer.ts` mutates `HTMLAudioElement.volume` for both 3-second biome crossfades (`crossfadeTo`) and voice-line ducking (`duck`). On iOS Safari and Capacitor WKWebView, `HTMLAudioElement.volume` is read-only (`1.0`), so neither ducking nor crossfading works — outgoing and incoming tracks play simultaneously at full volume for 3 seconds on every biome transition.
* **Plan:**
  1. Route music playback through the shared Web Audio `AudioContext` using a `GainNode` per slot (either via `AudioBufferSourceNode` with lazy fetch/decode + streaming fallback, or `MediaElementAudioSourceNode` connected through `GainNode` — verify WKWebView behavior on a real iOS device, since `decodeAudioData` + `AudioBufferSourceNode` is the most reliable on iOS).
  2. Drive crossfades and ducking with `gain.linearRampToValueAtTime()` instead of `setInterval` ticks.
  3. Keep `setMuted`, `pause`, `resume`, and `reset` semantics identical so existing audio tests/guarantees hold.

### 03 · Multiplayer Mobile Jump Button Parity
* **Problem:** `components/HUD.tsx` renders a bottom-left `JumpButton` in single-player, whereas `components/MultiplayerGameCanvas.tsx` only renders `TrickDpad` and relies on tapping the canvas.
* **Plan:** Extract `JumpButton` from `components/HUD.tsx` into its own shared component and render it in `components/MultiplayerGameCanvas.tsx` (hidden while a gamepad is connected, matching single-player).

---

## Phase 2 — Touch Ergonomics, Onboarding & Juice

### 04 · Compact Trick D-Pad & Optional Right-Half Swipe Gestures
* **Problem:** The plus-shaped `TrickDpad` (`174×174px` at `rgba(255,255,255,0.8)`) sits in the bottom-right corner — covering ~45% of the right-hand vertical height on a 390px-tall landscape phone right where obstacles spawn.
* **Plan:**
  1. Make `TrickDpad` slightly more compact and translucent on short touch viewports (`max-height: 450px`) while keeping touch targets ≥ 44×44pt.
  2. Add right-half canvas swipe gestures (`hooks/useEngineInput.ts`): quick swipe ↓ backflip, ↑ frontflip, ← superman, → no-hander (with a deadzone so taps on the left/right still jump reliably).
  3. Offer a simple toggle in Pause / Settings (`D-Pad` / `Swipe` / `Both`, defaulting to `Both` or `D-Pad`).

### 05 · First-Run Onboarding & Mechanic Discovery
* **Problem:** `components/StartScreen.tsx` currently only says *"Jump and double-jump to avoid obstacles"*. New players aren't told they can grind/ride bus stops and shipping containers, launch off ramps, or chain pose + flip combos.
* **Plan:**
  1. Update the Start Screen subtitle to hint at the real loop (e.g., *"Jump, grind & chain tricks across 4 worlds"*).
  2. Add 3 lightweight, non-blocking diegetic hints shown once per install (tracked in `localStorage`):
     * First ramp approaching: *"Launch & flip!"*
     * First rideable rooftop (bus stop/container): *"Land on top to grind!"*
     * First trick landed: *"Chain tricks to build your multiplier!"*

### 06 · Record & Bundle Edy's Voice Clips
* **Problem:** `VoiceManager` and `game/voiceLines.ts` are fully wired, but `public/voice/manifest.json` is currently empty (`{"files": []}`).
* **Plan:**
  1. Record/source short, punchy clips for core cues (run start, big trick, combo cash-in, crash variants, ambulance revive, biome entry, new best).
  2. Log every clip in `public/voice/CREDITS.md`, drop audio files into `public/voice/`, and run `npm run voice:manifest`.
  3. Verify ducking works cleanly on iOS once item #02 lands.

### 07 · Extra Landing, Ramp & Trick Sensory Juice
* **Plan:**
  * Add small pooled ground dust puffs on jump takeoff and landing.
  * Add synthesized SFX in `game/SoundManager.ts` for ramp launch whoosh, mid-air flip/pose swoosh, soft tire landing thump, and a sketchy-landing wobble scrape.

---

## Phase 3 — Retention & Viral Sharing

### 08 · Progression Tuning & Challenge-Based Bike Unlocks
* **Problem:** The 6 bikes in `game/skins.ts` currently top out at score `1050`, which combo chains and grinds reach quickly.
* **Plan:**
  1. Add 2–4 additional bikes or higher-tier score milestones (e.g., `1500`, `2500`, `4000`), or mix in challenge unlocks (e.g., *"Reach Night Tokyo"*, *"Land a 5× combo"*, *"Finish a multiplayer race"*).
  2. Leverage the existing `requirement: string` field in `NextUnlock` (`game/skins.ts`), which was already designed for non-score unlocks.

### 09 · 3-Slot Local Mini-Missions
* **Goal:** Give players clear "one more run" goals that teach every mechanic without requiring accounts or a backend.
* **Plan:**
  1. Add `game/Missions.ts` (pure, persisted in `localStorage`) with a pool of ~25 bite-sized objectives across tiers (e.g., *"Land a Backflip"*, *"Grind 2 rooftops in one run"*, *"Reach Dubai"*, *"Land a Superman Backflip combo"*, *"Reach a ×3 combo"*, *"Survive a rescue"*).
  2. Always keep 3 active missions; subscribe to `GameEvent` (`game/events.ts`) to evaluate progress with zero extra engine coupling.
  3. Show a subtle toast on completion during a run and display the 3 mission slots cleanly on Pause & Game Over.

### 10 · Shareable Multiplayer Invite Links (`?room=CODE`)
* **Goal:** Turn cross-platform web + mobile multiplayer into an effortless friend-to-friend growth loop.
* **Plan:**
  1. Read `?room=XXXX` in `app/multiplayer/page.tsx` and pre-fill / auto-open the join flow in `MultiplayerLobby.tsx`.
  2. Add a **"Share Invite Link"** button in the room lobby using `@capacitor/share` (falling back to `navigator.share` / clipboard copy on web) that shares `https://edyonbike.com/multiplayer?room=<CODE>`.
  3. Because the web app runs in mobile Safari/Chrome, friends can tap the link and race in seconds without installing anything first. Optionally add a subtle non-intrusive store link on the web post-race screen.

### 11 · Shareable Run Card on Game Over
* **Plan:** Add an optional **Share** icon/button on `GameOverScreen.tsx` that renders a crisp offscreen canvas card (selected bike sprite, score, personal best badge, best combo / biome reached, and `edyonbike.com`) and opens the native share sheet (`@capacitor/share`) or downloads/copies on desktop.

---

## Phase 4 — Store Assets, Audio Compression & Submission Prep

### 12 · True 1024×1024 Full-Bleed PNG Icon & Splash Assets
* **Problem:** `assets/icon-only.png`, `assets/icon-foreground.png`, `assets/icon-background.png`, and `public/icon-*.png` are currently 512×512 JPEGs saved with `.png` extensions and pre-rounded white corners. Apple requires a true 1024×1024 full-bleed PNG (no rounded corners, no alpha) and will reject or render white corner artifacts.
* **Plan:**
  1. Export a true 1024×1024 full-bleed PNG of the icon artwork (square canvas, background extending to all edges) plus clean Android adaptive foreground/background layers and a 2732×2732 splash source.
  2. Replace files in `assets/` and `public/`, then run `npm run cap:assets` and verify outputs in `ios/App/App/Assets.xcassets/` and `android/app/src/main/res/mipmap-*/`.

### 13 · Music Licensing Audit, Bundle Compression & In-App Credits
* **Problem:** The 4 music tracks in `public/` total ~19.2 MB (`music.mp3` 5.8 MB, `music-dubai.mp3` 5.8 MB, `music-tokyo.m4a` 5.6 MB, `music-austria.mp3` 2.0 MB), and licensing/attribution needs to be verified before App Store distribution.
* **Plan:**
  1. Verify commercial/App Store distribution rights for all 4 biome tracks.
  2. Re-encode 320 kbps tracks to ~128–160 kbps AAC/MP3 (saving ~8–10 MB on the native download with no audible loss on phone speakers).
  3. Add a compact **About / Credits** modal accessible from `StartScreen` listing music & voice credits, controls reference, and a link to the privacy policy.
  4. Remove untracked source audio files from the local workspace root (`PHENG - TOKYO DRIFT (EDIT).wav`, `austria - Delicate_Case_II_KLICKAUD.mp3`).

### 14 · Store Submission, Preview Media & Launch Checklist
* Complete Stages 4 & 5 in [PLAN.md](../../PLAN.md):
  * Publish a minimal Privacy Policy URL (e.g., `/privacy` route on `edyonbike.com` stating what leaderboard/multiplayer data is stored and confirming zero tracking/ads).
  * Set `NEXT_PUBLIC_MULTIPLAYER_HOST` in `.env.capacitor` before running `npm run build:mobile` so multiplayer is enabled in store builds.
  * Capture landscape screenshots for iPhone 6.7", 6.5", iPad 12.9", and Google Play + record a 15-second vertical/landscape preview clip showcasing a ramp → combo → grind → funny crash → ambulance rescue.
  * Ship a short **TestFlight** + **Google Play Internal Testing** pass on real phones (checking Retina sharpness, iOS music crossfade/ducking, haptics, notch insets, and offline replay) before flipping to public release.
  * Optional post-`v1.0`: Apple Game Center & Google Play Games achievements/leaderboards.

---

## Suggested Execution Order

1. **Make native rock-solid:** `01` → `02` → `03` → `12` → `13` (unblocks TestFlight & Play Internal Testing right away).
2. **Polish the first 5 minutes:** `04` → `05` → `06` → `07`.
3. **Add retention & sharing:** `08` → `09` → `10` → `11`.
4. **Ship v1.0:** `14`.
