# Edy on Bike

A 2D side-scrolling bike game, made for my son Edy. Ride through four worlds, pull tricks off
ramps and rails, chain them into combos, and race friends in real time.

**Play it at [play.edyonbike.com](https://play.edyonbike.com)** · [edyonbike.com](https://edyonbike.com)

![Edy pulling a trick in the suburbs](docs/store/screenshots/play-phone/01-tricks.jpg)

## Features

- **Four worlds** that change as you ride: the Suburbs, Dubai, snowy Austria and night Tokyo
- **Tricks and combos**: backflip, frontflip, Superman, No Hander and grinds, chained for a multiplier
- **Eight bikes** unlocked by your best score, and **30+ missions** with three active at a time
- **Real-time multiplayer** rooms with invite links and quick play
- A public **leaderboard**, a shareable run card, music, voice lines and varied crashes
- Touch, swipe, keyboard and gamepad controls, plus haptics in the native apps
- No ads, purchases or accounts; analytics are cookieless (see the [privacy page](app/privacy/page.tsx))

Runs in the browser and as iOS and Android apps built from the same code.

## Tech stack

- **Next.js 16** (App Router), **React 19**, **TypeScript** (strict)
- A custom **HTML5 Canvas** engine and physics in `game/`, with no game or physics library
- **Upstash Redis** for the leaderboard and rate limiting, hosted on **Vercel**
- **Cloudflare Workers + Durable Objects** ([PartyServer](https://www.npmjs.com/package/partyserver)) for multiplayer
- **Capacitor 8** for the native iOS and Android apps
- **PostHog** (cookieless) for product analytics, **Vitest** for unit tests

## Getting started

Needs Node.js 20.9 or newer (22 is what CI uses; `nvm use` picks it up from `.nvmrc`).

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and press **Space** to start.

| Action | Keyboard | Touch |
|---|---|---|
| Jump, double jump | Space | Jump button |
| Tricks | Arrow keys | D-pad or swipes |
| Pause | Esc or P | Pause button |

Gamepads work too: A jumps, the D-pad or left stick does tricks.

For multiplayer, run the Worker in a second terminal (`cd party && npm install && npm run dev`)
and open [/multiplayer](http://localhost:3000/multiplayer). [MULTIPLAYER.md](MULTIPLAYER.md) has
the details and the deploy steps.

## Project layout

| Path | What's there |
|---|---|
| `app/` | Next.js routes: the game, `/multiplayer`, `/privacy`, and the leaderboard API (`api/leaderboard/`) |
| `game/` | Engine, physics, tricks, crashes, missions, biomes (`environments/`) and canvas rendering (`rendering/`) |
| `components/`, `hooks/` | React UI around the canvas (start, HUD, pause, game over, multiplayer) and the UI kit in `components/ui/` |
| `lib/` | Leaderboard storage and API helpers, sharing, analytics and small shared utilities |
| `party/` | Multiplayer server (Cloudflare Worker), type-checked and deployed on its own |
| `android/`, `ios/` | Capacitor native projects |
| `scripts/` | Audio generation, icon pipeline and store graphics tooling |
| `public/` | Music, voice clips and icons served as static files |
| `docs/` | Design plans, store listing and publishing steps, credits |

Server-only route handlers are named `route.web.ts`, so the static export for the native apps
leaves them out. The apps call the hosted API instead.

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Next.js dev server on port 3000 |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Type check |
| `npm run build` / `npm start` | Production build and server |
| `npm run build:mobile` | Static export for the native apps (env from `.env.capacitor`), then `cap sync` |
| `npm run cap:ios` / `npm run cap:android` | Open the native project in Xcode or Android Studio |
| `npm run cap:assets` | Generate the iOS and Android icons and splash screens from `assets/` |
| `npm run icons:render` | Regenerate the full-bleed icon sources from the original icon ([scripts/icons](scripts/icons/README.md)) |
| `npm run store:graphics` | Render the share image (`public/og-image.png`) and the Play feature graphic |
| `npm run store:screenshots` | Capture App Store and Play screenshots (needs `npm run dev` and the local Worker running) |
| `npm run store:check` | Check the [store copy](docs/store/listing.md) against each field's character limit |
| `npm run voice:manifest` | Regenerate the voice-clip manifest in `public/voice/` |
| `npm run audio:check` / `npm run audio:list` | Validate or list the music and voice prompts, without calling ElevenLabs |
| `npm run audio:music` / `npm run audio:voice` | Generate audio with ElevenLabs (needs an API key, see [scripts/audio](scripts/audio/README.md)) |

In `party/`: `npm run dev` (local Worker on port 8787), `npm run typecheck` and `npm run deploy`.

## Environment

Copy `.env.local.example` to `.env.local`. Nothing is required for local dev: without Redis the
leaderboard is stored in a gitignored `data/leaderboard.json`, and without a multiplayer host the
app uses the local Worker on `localhost:8787`.

Production needs the Upstash Redis credentials (leaderboard), `NEXT_PUBLIC_MULTIPLAYER_HOST`
(multiplayer) and optionally `NEXT_PUBLIC_POSTHOG_KEY` (analytics). The example file explains each
one. `.env.capacitor` holds the native build's public settings, and `.env.op` holds 1Password
references (never keys) for the audio tools.

## Contributing workflow

- Branch off `dev` as `feature/<name>` or `fix/<name>`, then open a PR into `dev`. `dev` is merged into `main` for releases.
- CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the type check, lint, tests and build, plus the Worker's type check, on every PR.
- [AI_INSTRUCTIONS.md](AI_INSTRUCTIONS.md) covers the architecture and the performance rules for the 60 fps game loop.

## Docs

- [MULTIPLAYER.md](MULTIPLAYER.md): multiplayer architecture, local setup and deploy
- [docs/store/publishing.md](docs/store/publishing.md): Capacitor builds and App Store / Google Play submission
- [docs/store/listing.md](docs/store/listing.md): store listing copy
- [docs/plans/](docs/plans/README.md): design notes for shipped features and the launch plan
- [Music](docs/music-credits.md) and [voice](public/voice/CREDITS.md) credits

## Security

Please report vulnerabilities privately, see [SECURITY.md](SECURITY.md).

## License

The source code is [MIT licensed](LICENSE). The music, voice clips, artwork and the Edy on Bike
name, logo and character are not: they are © 2026 Peter Vidlička or their credited owners, all
rights reserved. [LICENSE-ASSETS.md](LICENSE-ASSETS.md) lists exactly which files that covers.
