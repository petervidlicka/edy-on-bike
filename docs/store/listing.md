# Store listing — Edy on Bike 1.0

Copy for App Store Connect and Google Play Console, ready to paste. Every field is
within its store's character limit; `node scripts/store/check-listing.mjs` checks the limits again
after you edit.

Facts the copy relies on (re-check them if the game changes): 4 worlds (Suburbs, Dubai,
snowy Austria, night Tokyo), 8 bikes unlocked by best score, 5 tricks (backflip, frontflip,
Superman, No Hander, grind), 30+ missions with 3 active at a time, real-time multiplayer
rooms with invite links, a public leaderboard, touch, swipe, keyboard and gamepad controls,
haptics, and no ads, purchases, accounts or tracking.

## Shared

| Field | Value |
|---|---|
| App name | Edy on Bike |
| Bundle ID / package | `com.edyonbike.app` |
| Version | 1.0 (build 1) |
| Price | Free, no in-app purchases |
| Privacy policy URL | https://edyonbike.com/privacy |
| Marketing / website URL | https://edyonbike.com |
| Support URL | **Open**: needs a page with a contact address (see [Open items](#open-items)) |
| Copyright | © 2026 Peter Vidlicka |
| Orientation | Landscape only |

### Description (App Store and Play full description)

<!-- listing:description max=4000 -->
```text
Edy on Bike is a fast, funny BMX side-scroller. Ride from quiet suburban streets to the Dubai desert, snowy Austria and neon Tokyo at night, jumping traffic, launching off ramps and stringing tricks together for huge combos.

TRICKS AND COMBOS
• Backflips, frontflips, Supermans and No Handers, and mix them in a single jump
• Grind along the tops of rideable obstacles
• Land trick after trick without crashing to grow your combo
• Hit a ramp just right for big air

FOUR WORLDS
The longer you ride, the further you travel. Each world has its own scenery, obstacles and music.

CRASH IN STYLE
Faceplants, car bonks, hanging from a tree: crashing is half the fun. Sometimes an ambulance even turns up to get you back on the bike.

UNLOCK 8 BIKES
Beat your best score to unlock new bikes, from the Road Racer to the Glacier.

MISSIONS
Three missions at a time, drawn from more than 30 challenges. Land a Superman Backflip, reach Dubai, chain a long combo and more.

RACE YOUR FRIENDS
Create a room, send the invite link and race head-to-head in real time. Then put your best run on the global leaderboard.

PLAY YOUR WAY
Tap or swipe on a touchscreen, use the keyboard, or pick up a game controller. Haptics make every landing feel solid.

NO ADS. NO PURCHASES. NO TRACKING.
Edy on Bike is free, with no ads, no in-app purchases, no accounts and no tracking.
```

## App Store Connect

<!-- listing:ios-subtitle max=30 -->
```text
BMX tricks across 4 worlds
```

Promotional text (can be changed without a new build):

<!-- listing:ios-promo max=170 -->
```text
Flip, grind and chain combos from the suburbs to neon Tokyo, then race your friends head-to-head. Free, with no ads and no in-app purchases.
```

Keywords (comma-separated, no spaces; the app name and category are already indexed, so they are not repeated):

<!-- listing:ios-keywords max=100 -->
```text
bmx,bicycle,stunt,trick,flip,grind,ramp,combo,jump,runner,endless,arcade,race,multiplayer,kids
```

What's new in this version:

<!-- listing:ios-whatsnew max=4000 -->
```text
First release. Have a good ride!
```

| Field | Value |
|---|---|
| Primary category | Games → Action |
| Secondary category | Games → Sports |
| Content rights | Contains no third-party content requiring rights beyond the licensed music credited in-app |
| Kids Category | Don't opt in (see [Open items](#open-items)) |

### App Privacy (nutrition label)

| Question | Answer |
|---|---|
| Do you or your partners collect data from this app? | Yes |
| Data type | User Content → **Gameplay Content** (leaderboard nickname, score and bike, only when the player chooses to save a score) |
| Linked to the user's identity? | No: there are no accounts, and scores aren't stored with IP addresses |
| Used for tracking? | No |
| Purpose | App Functionality |

Not declared, because none of it is stored beyond serving the request in real time: the IP rate-limit
counters (expire after about a minute and aren't linked to scores) and multiplayer room state (memory only,
gone when the room closes). Everything else stays on the device.

### Age rating questionnaire

Answer **None / No** to everything except:

| Question | Answer | Why |
|---|---|---|
| Cartoon or fantasy violence | None | Crashes are slapstick falls off a bike, with no aggression towards characters. If review pushes back, change to "Infrequent/Mild" |
| User-generated content / messaging | Yes, nicknames only | Nicknames show on the leaderboard and in multiplayer rooms; they pass a blocklist filter. There's no chat |
| Unrestricted web access | No | |

Expected result: 4+ (9+ if review rates the crashes as mild cartoon violence).

### App Review notes

<!-- listing:ios-review-notes max=4000 -->
```text
No account or login is needed. Tap the start screen to ride, then tap the right half of the screen to jump (tap again in the air to double-jump). Use the on-screen trick pad, or switch to swipe controls in the pause menu: up/down for flips, left/right for pose tricks.

Multiplayer needs a second player: tap Multiplayer, create a room and open the invite link on a second device, or in any browser at https://edyonbike.com, to join the same room.

Saving a score to the leaderboard is optional and asks only for a nickname, which is filtered for offensive words. The app has no ads, in-app purchases, tracking or third-party analytics.
```

### Screenshots

The app runs on iPhone and iPad, so both sets are required. Landscape, PNG or JPEG, no alpha.

| Set | Size (landscape) | Count |
|---|---|---|
| iPhone 6.9" (iPhone 16/17 Pro Max) | 2868 × 1320 (or 2796 × 1290) | 3–10 |
| iPad 13" | 2752 × 2064 (or 2732 × 2048) | 3–10 |

Apple scales the 6.9" set down for smaller iPhones, so a 6.5" set is optional.

## Google Play Console

<!-- listing:play-title max=30 -->
```text
Edy on Bike: BMX Tricks
```

<!-- listing:play-short max=80 -->
```text
Jump, flip & grind a BMX across 4 worlds, then race your friends. No ads.
```

Full description: the [shared description](#description-app-store-and-play-full-description) above.

| Field | Value |
|---|---|
| App or game | Game |
| Category | Action |
| Tags | Action, Arcade, Casual, Racing, Sports (pick up to 5 from Play's list) |
| Contains ads | No |
| In-app purchases | No |
| Contact email | **Open**: same address as the privacy policy |
| Feature graphic | [`docs/store/play-feature-graphic.png`](play-feature-graphic.png) (1024 × 500, no alpha) |
| App icon | 512 × 512 PNG: upload `public/icon-512x512.png` |

### Data safety

| Question | Answer |
|---|---|
| Does the app collect or share user data? | Collects: yes. Shares: no |
| Data type | App activity → **Other user-generated content** (leaderboard nickname, score and bike) |
| Collection | Optional: only if the player saves a score |
| Ephemeral processing | No: it stays on the leaderboard until removal is requested |
| Purpose | App functionality |
| Encrypted in transit | Yes (HTTPS / WSS) |
| Can users request deletion? | Yes, via the contact in the privacy policy |

Multiplayer room data is processed only in memory while players are connected, which is the "processed
ephemerally" case, so it isn't declared.

### Content rating (IARC)

Category: Game. Answer **No** to violence, fear, sexuality, language, controlled substances, gambling and
crude humour. Answer **Yes** to "Does the app allow users to interact or exchange content?": nicknames are
shown on the leaderboard and in multiplayer rooms, with no chat. Expected result: PEGI 3 / ESRB Everyone,
with the "Users Interact" note.

### Target audience

See [Open items](#open-items). If under-13s are included, the app must meet Play's Families policy (it
already has no ads, no tracking and a privacy policy).

### Screenshots

| Set | Size | Count |
|---|---|---|
| Phone | 1920 × 1080 (16:9 landscape; min 1080 px for promotion) | 4–8 |
| 7" tablet | 1920 × 1200 | optional, up to 8 |
| 10" tablet | 2560 × 1600 | optional, up to 8 |

## Screenshot shot list

Captured, eight per set, in upload order:

| Set | Folder | Size |
|---|---|---|
| App Store iPhone 6.9" | [`screenshots/ios-iphone-6.9/`](screenshots/ios-iphone-6.9/) | 2868 × 1320 |
| App Store iPad 13" | [`screenshots/ios-ipad-13/`](screenshots/ios-ipad-13/) | 2752 × 2064 |
| Play phone | [`screenshots/play-phone/`](screenshots/play-phone/) | 1920 × 1080 |

They're JPEGs with no alpha, captured from the dev build with `npm run store:screenshots` (see the script
header for what must be running). Re-run it after visible UI changes. Captions are optional overlays; keep
them to the short line given.

| # | Moment | Caption |
|---|---|---|
| 1 | Mid-air Superman Backflip off a ramp in the suburbs, combo counter visible | Flip, grind, combo |
| 2 | Grinding along a rideable obstacle | Grind anything you can land on |
| 3 | Dubai desert with traffic coming the other way | 4 worlds to ride through |
| 4 | Snowy Austria | Snowy Austria… |
| 5 | Night Tokyo in the rain with neon reflections | …and neon Tokyo |
| 6 | Multiplayer race HUD with two riders | Race your friends |
| 7 | Bike picker on the start screen with locked bikes visible | Unlock 8 bikes |
| 8 | A crash with the ambulance arriving | Crash in style |

Video previews (optional): App Store 15–30 s landscape app preview; Play takes a YouTube URL. Suggested cut:
ramp → combo → grind → biome change → funny crash → ambulance.

## Open items

1. **Support URL and contact email.** App Store Connect needs a Support URL with a way to reach you, and
   Play needs a contact email. Both wait on the real contact that replaces the placeholder in
   `app/privacy/page.tsx` (task 4.3). The simplest option is to use https://edyonbike.com/privacy as the
   Support URL once it has the contact line.
2. **Kids / families positioning.** The game is made for a child, but the Apple Kids Category requires a
   parental gate before any link out of the app (the in-app credits link to Uppbeat and the privacy page).
   Recommendation for 1.0: don't opt into the Kids Category; on Play, choose the target age groups honestly,
   and if they include under-13s, accept the Families policy declarations.
3. **Preview video** is still to be recorded (optional). Before uploading, check the screenshots still match
   the build you submit.
4. **Cross-play for review.** The review notes say a browser at edyonbike.com can join an app room. Check
   that before submitting: the web build and the native build must point at the same multiplayer host.
