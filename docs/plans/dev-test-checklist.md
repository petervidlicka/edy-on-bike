# Dev test checklist (before the 1.0 release)

Everything below was left unverified by a pull request merged to `dev` (#96 to #119).
It is grouped by where you can test it, so one sitting covers one section.
The PR number after each item says where the detail is.

**Before you start**

- Test a build of `dev` that includes #119 (two new bikes), the last feature PR.
- The debug course (`?obstacles=debug`) and the debug buttons only work on a local `npm run dev`, not on the deployed dev site.
- The IDKFA cheat unlocks every bike; a run with a cheat is not ranked.

## 1. Native builds (do this first, it can block everything else)

- [ ] `npm run build:mobile` finishes and `npx cap sync` reports the share and filesystem plugins (#108, #118)
- [ ] iOS: Xcode resolves the new Swift packages and the app builds and installs (#108, #118)
- [ ] Android: Gradle builds with the filesystem plugin, the project's first Kotlin-based plugin (#118)
- [ ] Xcode asset catalog shows no icon warnings (#98)
- [ ] iPhone: home-screen icon and launch screen look right (#98)
- [ ] Android: launcher icon under round, squircle and square masks; Android 12+ system splash (#98)

## 2. iPhone, in the app and in Safari

### Native shell (app only)
- [ ] No status bar or home indicator; a swipe up from the bottom mid-run needs a second swipe to leave the app
- [ ] Opening Control Center mid-run opens the pause menu
- [ ] iPad: the app fills the screen in both landscape directions and offers no Split View or Slide Over

### Picture and performance
- [ ] Everything is sharp at 3×: rider, obstacles, text, bike picker thumbnails (#96)
- [ ] Frame rate holds in Tokyo at night with rain, the busiest scene (#96)
- [ ] No memory warning or reload over a full lap of all four biomes (#96, #101)
- [ ] First obstacle arrives at a comfortable time; zoom-out on high jumps keeps the rider in view (#100)
- [ ] On a small phone: ghost names, the height marker and the combo label are still readable (#100)

### Sound (by ear; none of it has been heard on a phone)
- [ ] Biome change is one smooth crossfade of about 3 s, never two tracks at full volume, no click (#101)
- [ ] Music dips under a voice line and comes back (#101)
- [ ] Silent switch on: note whether the game is still audible. This is decision 10 (#101)
- [ ] Music muted in the game: your own music or podcast keeps playing (#101)
- [ ] After a phone call, Siri or an app switch: tap the canvas or Resume and both music and effects return (#101)
- [ ] Music loops without a gap (#101)
- [ ] New Austria and Tokyo tracks sit well under effects and voice; Tokyo's loudest moments are not harsh (#106)
- [ ] Ramp, trick and landing sounds: pitch and level feel right against the older effects (#110)
- [ ] Trick landing followed by an immediate jump, with music: no audible distortion (#110, limiter question)
- [ ] Voice clips: crash and big-trick lines are not too frequent; "Oof!" is not harsh on the phone speaker (#103)
- [ ] High-jump line plays on ramp and container launches, not on ordinary double jumps, and is not too chatty (#104)

### Haptics (physical iPhone only; Simulator has no Taptic Engine)
- [ ] Clean trick landing (medium), big / ×3+ landing (heavy), sketchy landing (light), and big-air launch (light) feel distinct and well-balanced
- [ ] Crash (error), ambulance revive (success), new personal best (success), bike unlock (success), and mission completion (success) buzz clearly without double-firing
- [ ] Vibration toggle in HUD / Pause silences haptics immediately and survives an app restart

### Controls
- [ ] Swipe tricks: each direction registers; no accidental tricks from a jump tap (#112)
- [ ] Right-thumb jump does not feel delayed with swipe controls on (#112)
- [ ] Control style setting survives a restart of the app (#112)
- [ ] Compact trick pad on a short screen: labels readable, pad comfortable under the thumb, also in a race (#102)

### New features
- [ ] Onboarding hints appear once each for ramp, rideable (grind) and trick, and never again (#109)
- [ ] Hints behave across pause and restart (#109)
- [ ] Dust puffs on takeoff and landing, including landing on a ramp slope and on a roof; visible in Dubai and Tokyo (#115)
- [ ] Missions: complete one in a real run; the toast shows; slots update on Pause and Game Over (#113, #117)
- [ ] Mission difficulty feels fair; "Grind a bus stop" is achievable at speed (#113)
- [ ] Missions settle correctly when leaving a run through the pause menu's Restart and Home (#117)
- [ ] Skip a mission from Game Over: one skip per run, the new mission counts from the next run (#117)
- [ ] New bikes: unlock at 1500 and 2500, ride Sunset Cruiser, check both on Austria snow and in Tokyo (#119)
- [ ] Bike picker scrolls to the selected bike, here and in the multiplayer lobby (#119)
- [ ] Credits panel opens, scrolls and closes by touch (#114)
- [ ] Privacy page reads well on the phone (#107)

### Sharing
- [ ] App: Share on Game Over opens the sheet with the run card image (#118)
- [ ] Image arrives in Messages, WhatsApp and Mail; note which keep the text and link (#118)
- [ ] Dismissing the sheet returns the button to idle (#118)
- [ ] Safari: share sheet works, including the "Tap to share" retry (#116)
- [ ] Run card looks right in Dubai, Austria and Tokyo themes (#116)
- [ ] Multiplayer invite: share sheet in the app and in Safari; the link opens the website with the room filled in (#108)

## 3. Android phone, in the app and in Chrome

Repeat section 2. These are the points most likely to differ:

- [ ] Sound checks from section 2 in the Android WebView (#101)
- [ ] Haptics checks from section 2 in the app and in Chrome, plus toggle persistence
- [ ] Sharpness and frame rate on a high-density screen (#96)
- [ ] Status and navigation bars stay hidden; an edge swipe shows them briefly and they hide again, also after the notification shade and an app switch
- [ ] Both landscape directions work (`userLandscape`), including on a tablet
- [ ] Pulling the notification shade mid-run opens the pause menu
- [ ] Swipe feel (#112)
- [ ] Run card image share and invite share (#116, #118, #108)
- [ ] System Back on the privacy page returns to the game; Back mid-run puts the app in the background, and coming back shows the pause menu

## 4. Mobile browser only

- [ ] Short phone: the "Tap for fullscreen" prompt overlaps "Home / change bike" in the pause menu until tapped. Known (#112)
- [ ] 667×375 screen: the Game Over panel scrolls to reach "Home / change bike" when missions show. Known (#117)

## 5. Desktop browser

- [ ] Move the window between monitors of different density, and try browser zoom: the canvas stays sharp (#96)
- [ ] Drag-resize a large window during a run: no stutter, no reset (#96, #100)
- [ ] 1920×1080: Tokyo tower windows look sharp (#100)
- [ ] Ultra-wide window: side bars hold during crash shake and zoom-out; the on-screen buttons sit over the bars beyond 2.4:1. Known (#100)
- [ ] Difficulty: desktop is harder than before because the view is now the same as on a phone (#100)
- [ ] Gamepad: credits panel close and scroll, the "B: close" hint, mission slots in the pause menu (#114, #117)

## 6. Multiplayer (two devices)

- [ ] Phone against desktop, and two phones of different screen shapes: the ghost lines up closely enough with obstacles (#100)
- [ ] Music starts on the first tap in a race (#101)
- [ ] Join through an invite link (#108)
- [ ] A new bike shows correctly to the other player. Needs the multiplayer worker deployed with the new bike ids (#119)

## 7. Decisions these tests should settle

- Decision 10: should the game respect the iOS silent switch?
- Is a limiter on the sound output needed (#110)?
- High-jump line: chance (80 %) and height threshold (#104).
- Dust puff strength, new sound levels, swipe thresholds.
- Protocol version bump at launch so old and new layouts are not matched together (#100).
