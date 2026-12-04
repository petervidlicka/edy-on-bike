# Edy on Bike — App Store Publishing Plan (Capacitor)

## Overview

Wrap the existing Next.js web game in Capacitor to publish on iOS App Store and Google Play Store. The game remains a web app rendered in a native WebView — no rewrite needed.

**Bundle ID:** `com.edyonbike.app`
**App Name:** Edy on Bike
**Publisher:** Peter Vidlicka

---

## Stage 1: Next.js Static Export — DONE

- [x] Conditional `output: "export"` in `next.config.ts` (triggered by `CAPACITOR_BUILD=1`)
- [x] `NEXT_PUBLIC_API_URL` env variable — empty for web (relative URLs), set to `https://play.edyonbike.com` for native builds
- [x] Leaderboard API calls use `NEXT_PUBLIC_API_URL` (resolved in `lib/leaderboardClient.ts`)
- [x] `.env.capacitor` holds the native build-time env vars; `npm run build:mobile` loads it

**To verify on your machine:** run `npm run build:mobile` and test with `npx serve out`

---

## Stage 2: Capacitor Setup — DONE

- [x] Installed `@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, `@capacitor/android`
- [x] Installed plugins: `@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor/haptics`, `@capacitor/share`, `@capacitor/filesystem`
- [x] Initialized Capacitor (`capacitor.config.ts`)
- [x] Added iOS and Android native projects
- [x] Configured splash screen (auto-hide, dark background) and status bar (dark overlay)
- [x] Android: locked to landscape in `AndroidManifest.xml`
- [x] iOS: locked to landscape in `Info.plist`, status bar hidden
- [x] Build scripts added to `package.json`:
  - `npm run build:mobile` — static export + cap sync
  - `npm run cap:ios` — open Xcode
  - `npm run cap:android` — open Android Studio
  - `npm run cap:assets` — generate all icons and splash screens
  - `npm run icons:render` — regenerate full-bleed source PNGs from the original icon

---

## Stage 3: App Icons & Splash Screens — DONE

- [x] Full-bleed 1024×1024 PNG icons (`assets/icon-only.png`, `icon-foreground.png`, `icon-background.png`) and 2732×2732 splash sources (`assets/splash.png`, `assets/splash-dark.png`) generated via `scripts/icons/prepare-original.mjs`
- [x] Ran `npm run cap:assets` and updated `ios/App/App/Assets.xcassets/`, `android/app/src/main/res/mipmap-*/`, `public/icon-*.png`, `app/icon.png`, and `app/apple-icon.png`
- [x] Compressed `public/splash-bg.png`
- [ ] Visually verify icons and splash screens on a real iPhone and Android device (no Xcode asset catalog warnings; round/squircle/square Android masks)

---

## Stage 4: iOS — App Store Submission (Manual)

### Prerequisites
- [ ] Apple Developer account ($99/yr) — enroll at developer.apple.com
- [ ] macOS with Xcode installed
- [x] Privacy policy published at `https://edyonbike.com/privacy` (website repo), with the in-app copy in `app/privacy/page.tsx` carrying the same contact
- [ ] Uncomment and set `NEXT_PUBLIC_MULTIPLAYER_HOST` in `.env.capacitor` (and deploy `party/` with the latest bike skins)

### Steps
1. Run `npm run build:mobile` to build and sync (verify Share, Filesystem, and Haptics Swift packages resolve)
2. Run `npm run cap:ios` to open Xcode
3. In Xcode:
   - Select your team under Signing & Capabilities → enable Automatic Signing
   - Verify bundle ID is `com.edyonbike.app`
   - Deployment target is already iOS 15.0, orientation is locked to landscape, and `ITSAppUsesNonExemptEncryption = false` is set in `Info.plist`
   - Confirm during archive/upload whether a `PrivacyInfo.xcprivacy` manifest is needed or already covered by Capacitor 8 SPM plugins
4. Test on a physical iPhone (Simulator has no Taptic Engine and cannot validate iOS Web Audio behavior):
   - Sharpness at 3×, biome music crossfades and voice ducking, silent-switch decision (`game/audioSession.ts`), haptics feel and vibration toggle, native run-card image sharing, and safe-area notch insets
5. In App Store Connect (appstoreconnect.apple.com):
   - Create a new app listing
   - Copy every field from [docs/store/listing.md](docs/store/listing.md) (description, keywords, privacy label, age rating, review notes)
   - Fill in: name, description, keywords, category (Games → Action)
   - Add screenshots (6.7" iPhone, 6.5" iPhone, 12.9" iPad at minimum)
   - Set age rating (4+ expected)
   - Set privacy policy URL to `https://edyonbike.com/privacy`
6. In Xcode: Product → Archive → Distribute App → App Store Connect (run a TestFlight pass first)
7. Submit for App Review

---

## Stage 5: Android — Google Play Submission (Manual)

### Prerequisites
- [ ] Google Play Developer account ($25 one-time) — play.google.com/console
- [ ] Android Studio installed (or just use the Gradle CLI)
- [x] Privacy policy published at `https://edyonbike.com/privacy` (website repo), with the in-app copy in `app/privacy/page.tsx` carrying the same contact
- [ ] Uncomment and set `NEXT_PUBLIC_MULTIPLAYER_HOST` in `.env.capacitor`

### Steps
1. Run `npm run build:mobile` to build and sync
2. Generate a signing keystore (keep it safe — cannot be changed after publishing):
   ```
   keytool -genkey -v -keystore edyonbike-release.keystore \
     -alias edyonbike -keyalg RSA -keysize 2048 -validity 10000
   ```
3. Configure signing in `android/app/build.gradle` (add `signingConfigs` block)
4. Test on a physical Android device (SDK 36 / Android 16 target enforces edge-to-edge — verify status/nav bar appearance in landscape, haptics feel, native run-card image sharing via FileProvider, and system Back button on `/privacy`)
5. Build release AAB:
   ```
   cd android && ./gradlew bundleRelease
   ```
6. In Google Play Console:
   - Create app → fill in name, description, category
   - Copy fields, data safety and content-rating answers from [docs/store/listing.md](docs/store/listing.md); feature graphic is `docs/store/play-feature-graphic.png`
   - Complete content rating questionnaire
   - Add screenshots and feature graphic
   - Set privacy policy URL to `https://edyonbike.com/privacy`
   - Upload AAB (start with internal testing track, then promote to production)
7. Submit for review

---

## Stage 6 (Optional / Future): Auth, IAP & Ads

Implement independently after the app is live in stores.

### 6a. User Accounts
- [ ] Choose auth provider (Firebase Auth or Supabase)
- [ ] Add Google Sign-In + Apple Sign-In (Apple requires it if you offer any social login)
- [ ] Link leaderboard entries to authenticated users
- [ ] Plugins: `@capacitor-firebase/authentication` or native sign-in plugins

### 6b. In-App Purchases
- [ ] Set up RevenueCat account (free tier available)
- [ ] Install `@revenuecat/purchases-capacitor`
- [ ] Configure products in App Store Connect and Google Play Console
- [ ] Implement purchase flow (e.g., unlock biomes, cosmetics)
- [ ] Add restore purchases functionality (required by Apple)

### 6c. Ads
- [ ] Set up AdMob account
- [ ] Install `@capacitor-community/admob`
- [ ] Ad placements: interstitial between sessions, rewarded for bonuses, optional banners
- [ ] Handle ad consent (GDPR / Apple ATT)

---

## Notes

- **Web version stays live** — Vercel deployment continues unchanged. The native app is an additional distribution channel.
- **Shared leaderboard** — both web and native users share the same leaderboard via the Vercel API.
- **Updating the app** — run `npm run build:mobile`, then submit new build to the stores. For minor updates, explore Capacitor live update plugins later.
- **Dev testing** — use `npx cap run ios` / `npx cap run android` for quick on-device testing.
- **CORS** — the leaderboard route allows the native apps' origins: `capacitor://localhost` on iOS and `https://localhost` on Android (Capacitor 6+ defaults `androidScheme` to `https`). If `server.androidScheme` is ever changed in `capacitor.config.ts`, update `ALLOWED_ORIGINS` in `app/api/leaderboard/route.web.ts` to match.
