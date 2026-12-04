# Mobile Launch & Growth Build Plan (v1.0)

**Goal:** Take Edy on Bike from `v0.2.0` (4 looping biomes, combos, grinds, funny crashes, haptics, gamepad support, Quick Play multiplayer) to a polished, free-to-play iOS App Store & Google Play `v1.0` launch with zero ads and zero IAP.

This plan complements [docs/store/publishing.md](../store/publishing.md) (Capacitor packaging & store submission steps) and builds on the completed [Fun & QoL roadmap](README.md). The split into PRs, their order and who builds each is in [mobile-launch-tasks.md](mobile-launch-tasks.md).

---

## Summary Table

| # | Item | Phase | Size | Status | Primary Files |
|---|---|---|---|---|---|
| 01 | HiDPI (`devicePixelRatio`) + virtual viewport scaling | 1 · Mobile Blockers | M | Shipped (`dev`: #96, #100) | `game/Engine.ts`, `game/Camera.ts`, `game/rendering/` |
| 02 | iOS Web Audio music routing (fix crossfade & ducking) | 1 · Mobile Blockers | S–M | Shipped (`dev`: #101) | `game/MusicPlayer.ts`, `game/audioSession.ts` |
| 03 | Multiplayer mobile Jump button parity | 1 · Mobile Blockers | XS | Shipped (`dev`: #94) | `components/JumpButton.tsx`, `components/MultiplayerGameCanvas.tsx` |
| 04 | Compact Trick D-pad & optional right-half swipe gestures | 2 · Ergonomics & Juice | M | Shipped (`dev`: #102, #112) | `components/TrickDpad.tsx`, `hooks/useEngineInput.ts`, `game/input/` |
| 05 | First-run onboarding & diegetic mechanic prompts | 2 · Ergonomics & Juice | S | Shipped (`dev`: #109) | `components/StartScreen.tsx`, `hooks/useOnboardingHints.ts`, `game/ApproachHintTrigger.ts` |
| 06 | Generate & bundle Edy's voice clips (ElevenLabs) | 1 · Mobile Blockers | S | Partial (`dev`: #103, #104); rest parked | `scripts/audio/`, `public/voice/` |
| 07 | Extra landing, ramp & trick sensory juice | 2 · Ergonomics & Juice | S | Shipped (`dev`: #110, #115) | `game/SoundManager.ts`, `game/rendering/DustRenderer.ts` |
| 08 | Progression tuning & challenge-based bike unlocks | 3 · Retention & Sharing | S | Score tiers shipped (`dev`: #119); challenges v1.1 | `game/skins.ts`, `components/UnlockProgress.tsx` |
| 09 | 3-slot local mini-missions | 3 · Retention & Sharing | M | Shipped (`dev`: #111, #113, #117) | `game/Missions.ts`, `hooks/useMissions.ts`, `components/MissionSlots.tsx` |
| 10 | Shareable multiplayer invite links (`?room=CODE`) | 3 · Retention & Sharing | S–M | Shipped (`dev`: #108) | `lib/inviteLink.ts`, `lib/share.ts`, `components/MultiplayerLobby.tsx` |
| 11 | Shareable run card on Game Over | 3 · Retention & Sharing | S | Shipped (`dev`: #116, #118) | `lib/runCard.ts`, `lib/renderRunCard.ts`, `components/GameOverShareButton.tsx` |
| 12 | True 1024×1024 full-bleed PNG icon & splash assets | 4 · Store & Launch | S | Shipped (`dev`: #98) | `assets/`, `public/`, `scripts/icons/` |
| 13 | Generated music (ElevenLabs), compression & Credits modal | 1 · Blockers / 4 · Store | S–M | Shipped (`dev`: #99, #106, #114) | `scripts/audio/`, `public/music*`, `components/CreditsModal.tsx` |
| 14 | Privacy policy, haptics QA, release config, TestFlight & Play Internal Test | 4 · Store & Launch | S | In progress (`/privacy`: #107; release config & QA remain) | `app/privacy/page.tsx`, `.env.capacitor`, `ios/`, `android/` |

---

## Phase 1 — Mobile Engine & iOS Audio Blockers

Fix these before cutting any App Store or Play Store release build.

### 01 · HiDPI (`devicePixelRatio`) + Virtual Viewport Scaling
* **Problem:** `Engine.resize()` currently sizes the canvas to raw CSS pixels (`canvas.width = w; canvas.height = h`) and runs world geometry in screen pixels. On 2×–3× Retina displays the canvas renders softly, and desktop players (~1920px wide) get more than double the obstacle sightline of phone players (~844×390px) — creating inconsistent difficulty and unfair cross-device multiplayer.
* **Plan:**
  1. Size the world from a fixed reference view of 844 × 390 world px (iPhone landscape, the device the game is tuned on): every screen shows at least that view. Narrower screens keep the 844 px width and gain height; wider screens keep the 390 px height and gain a little width, capped at 2.4:1 so ultra-wide monitors don't gain excessive reaction time.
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

### 06 · Generate & Bundle Edy's Voice Clips
* **Status:** First batch shipped on `dev` (#103, #104): 11 clips across `crash`, `big-trick`, and `big-air` (`cool_older_kid` voice). **Remaining 14 clip sets are parked for post-v1.0** (`VoiceManager` reads `public/voice/manifest.json`, so ungenerated sets stay silent with zero 404s).
* **Plan (for reference if resumed later):**
  1. Generate clips with ElevenLabs using `scripts/audio/generate_voice.py` in the picked `cool_older_kid` voice.
  2. Install picked takes under the existing clip-set names (`crash-<n>.mp3`, `big-trick-<n>.mp3`, …); log every clip in `public/voice/CREDITS.md` and run `npm run voice:manifest`.
  3. Verify voice ducking cleanly on a real iOS device.

### 07 · Extra Landing, Ramp & Trick Sensory Juice
* **Plan:**
  * Add small pooled ground dust puffs on jump takeoff and landing.
  * Add synthesized SFX in `game/SoundManager.ts` for ramp launch whoosh, mid-air flip/pose swoosh, soft tire landing thump, and a sketchy-landing wobble scrape.

---

## Phase 3 — Retention & Viral Sharing

### 08 · Progression Tuning & Challenge-Based Bike Unlocks
* **Problem:** The original 6 bikes in `game/skins.ts` topped out at score `1050`, which combo chains and grinds reach quickly. **Status:** 8 bikes now (score tiers `300 / 400 / 550 / 750 / 1050 / 1500 / 2500`, Sunset Cruiser and Glacier added as recolours); challenge-based unlocks are deferred to v1.1.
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
  2. Add a **"Share Invite Link"** button in the room lobby using `@capacitor/share` (falling back to `navigator.share` / clipboard copy on web) that shares `https://play.edyonbike.com/multiplayer?room=<CODE>`.
  3. Because the web app runs in mobile Safari/Chrome, friends can tap the link and race in seconds without installing anything first. Optionally add a subtle non-intrusive store link on the web post-race screen.

### 11 · Shareable Run Card on Game Over
* **Plan:** Add an optional **Share** icon/button on `GameOverScreen.tsx` that renders a crisp offscreen canvas card (selected bike sprite, score, personal best badge, best combo / biome reached, and `edyonbike.com`) and opens the native share sheet (`@capacitor/share`) or downloads/copies on desktop.

---

## Phase 4 — Store Assets, Audio Compression & Submission Prep

### 12 · True 1024×1024 Full-Bleed PNG Icon & Splash Assets
* **Status:** Shipped on `dev` (#98). Kept and upscaled the original Gemini-generated icon artwork via `scripts/icons/prepare-original.mjs` into true full-bleed 1024×1024 PNGs (no alpha / rounded white corners), Android adaptive foreground/background layers, and 2732×2732 splash sources; ran `npm run cap:assets` and compressed `public/splash-bg.png`.

### 13 · Generated Music, Bundle Compression & In-App Credits
* **Status:** Shipped on `dev` (#99, #106, #114). Austria (`austria_c`) and Tokyo (`tokyo_b`) tracks generated with ElevenLabs at 90 s / 128 kbps; Suburban and Dubai kept and re-encoded at 128 kbps; all four normalised to −14 LUFS (~7.4 MB total, down from ~19.2 MB). Credits modal (`components/CreditsModal.tsx`) shipped with Uppbeat licence codes, ElevenLabs credits, controls reference, and `/privacy` link. Untracked raw source audio files cleaned from the local workspace root.

### 14 · Store Submission, Haptics Polish, Preview Media & Launch Checklist
* Complete Stages 4 & 5 in [docs/store/publishing.md](../store/publishing.md):
  * Done: the contact line in `app/privacy/page.tsx` is filled in, and the public policy is at `https://edyonbike.com/privacy` (website repo).
  * Set `NEXT_PUBLIC_MULTIPLAYER_HOST` in `.env.capacitor` before running `npm run build:mobile` so multiplayer is enabled in store builds, and deploy `party/` with the new bike IDs (#119).
  * **Haptics in v1.0:** Haptics (`@capacitor/haptics` + `navigator.vibrate` in `lib/haptics.ts`, `hooks/useHapticFeedback.ts`, `hooks/useMissions.ts`) are wired for clean/big/sketchy landings, big air launches, crashes, revives, new personal bests, bike unlocks, and mission completions, with a persisted toggle in HUD/Pause. Verify Taptic Engine & Android vibration feel on real devices before cutting the release.
  * Set up iOS signing & Android release keystore, check Privacy Manifest on archive/upload, and verify Android SDK 36 edge-to-edge / status bar behavior (`ITSAppUsesNonExemptEncryption = false` is already set in `Info.plist`).
  * Capture landscape screenshots for iPhone 6.7", 6.5", iPad 12.9", and Google Play + record a 15-second preview clip showcasing a ramp → combo → grind → funny crash → ambulance rescue.
  * Ship a short **TestFlight** + **Google Play Internal Testing** pass on real phones (checking Retina sharpness, iOS music crossfade/ducking, haptics, notch insets, native run-card sharing, and offline replay) before flipping to public release.
  * Optional post-`v1.0`: Apple Game Center & Google Play Games achievements/leaderboards, challenge-based bike unlocks, and remaining voice clip sets.

---

## Suggested Execution Order

1. **Make native rock-solid:** `03` and `01` on the engine side; in parallel, the audio track `13` (generator tools, new music) → `06` → `02`; plus `12` (unblocks TestFlight & Play Internal Testing right away). The audio track starts first because picking takes needs listening rounds.
2. **Polish the first 5 minutes:** `04` → `05` → `07`.
3. **Add retention & sharing:** `08` → `09` → `10` → `11`.
4. **Ship v1.0:** `13` (credits modal) → `14`.
