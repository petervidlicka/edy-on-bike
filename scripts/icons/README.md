# App icon renderer

Draws the app-icon candidates with the game's own rider, bike and Tokyo night-sky code, so
the icon matches what players see. Local authoring tool only: not part of CI or the app build.

## Run

```
npm run icons:render                       # candidates a, b, c + derivatives for b
npm run icons:render -- --only=a,c         # subset
npm run icons:render -- --derivatives=c    # derivatives for another candidate
CHROME_PATH=/path/to/chrome npm run icons:render
```

Needs Google Chrome (default `/Applications/Google Chrome.app/...`, override with `CHROME_PATH`).

## How it works

`render.mjs` bundles `entry.ts` with esbuild (it imports the real game code via `@/game/...`),
then loads it in headless Chrome once per image. The page draws on a canvas and writes the PNG
as a data URL into the DOM, which the script reads with `--dump-dom`. Alpha is stripped with
`sharp` (already in `node_modules` via Next.js) for every opaque output.

Strokes are thickened by wrapping the 2D context so each `lineWidth` is multiplied
(`strokeBoost`), then a sticker-style outline is stamped around the silhouette. No game code
is modified.

## Output (`scripts/icons/out/`, git-ignored)

Per candidate folder (`a-game-true-day`, `b-bold-simple`, `c-night-tokyo`):

- `icon-1024.png`: opaque, full-bleed, square, no alpha (what Apple wants; the OS rounds corners)
- `contact-sheet.png`: 1024/180/120/60/32 px with an iOS-style mask, preview only

For the derivatives candidate (`b` by default): `foreground-1024.png` (transparent, rider inside
the central 66% safe zone), `background-1024.png` (opaque sky), `splash-2732.png` (rider at 25%
width on `#18181b`).

## Stage 2: candidate to installed icon

1. Owner picks a candidate; run `npm run icons:render -- --only=<x> --derivatives=<x>`.
2. Copy into `assets/`: `icon-1024.png` -> `icon-only.png`, `foreground-1024.png` ->
   `icon-foreground.png`, `background-1024.png` -> `icon-background.png`,
   `splash-2732.png` -> `splash.png` (and `splash-dark.png`).
3. Downscale `icon-1024.png` to `public/icon-192x192.png`, `public/icon-512x512.png`,
   `app/icon.png` and `app/apple-icon.png` (180).
4. Run `npm run cap:assets` to regenerate the `ios/` and `android/` resources.
