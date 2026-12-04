# App icon pipeline

Every app icon and splash image is derived from one source file:
`assets/original/icon-original-512.jpg` (a 512 px JPEG with white rounded corners baked in).

## Run

```
npm run icons:render   # source JPEG -> PNGs in assets/, app/, public/
npm run cap:assets     # assets/ -> native iOS/Android resources (iOS + Android only)
```

Run both, in that order; running them twice leaves `git status` clean. `cap:assets` is the
Capacitor tool followed by our own `android-adaptive.mjs`.

## What is tuned to this one image

`prepare-original.mjs` contains constants chosen for this exact artwork: the white threshold and
corner box used to remove the baked-in rounded corners, the 14 px mask growth (valid because
only flat sky lies near the corners; the nearest cloud is ~70 px away), and the subject-colour
test used to find the rider's bounding box. A different source image is not guaranteed to work;
re-check the corners (contrast-stretched) and the Android composite by eye. The script throws if
the foreground scale falls outside (0, 1].

## Outputs of `icons:render`

| File | Size | Notes |
| --- | --- | --- |
| `assets/icon-only.png` | 1024 | opaque, full-bleed master (iOS icon source) |
| `assets/icon-background.png` | 1024 | opaque flat sky colour (median of the artwork) |
| `assets/icon-foreground.png` | 1024 | transparent, edges feathered; only an input the Capacitor tool requires |
| `assets/splash.png`, `splash-dark.png` | 2732 | `#18181b` with the icon as a rounded tile (28% wide) |
| `public/icon-512x512.png`, `public/icon-192x192.png` | 512, 192 | PWA icons (`app/manifest.ts`) |
| `app/icon.png`, `app/apple-icon.png` | 512, 180 | Next.js favicon and touch icon |

## Android files: tool versus our step

`cap:assets` runs `@capacitor/assets` with `--ios --android` (no web target, which would write a
stray `icons/` folder and `public/manifest.webmanifest`), then `android-adaptive.mjs`.

- Written by the tool: legacy `mipmap-*/ic_launcher.png` and `ic_launcher_round.png`, the
  `drawable*/splash.png` files, and all iOS resources. The tool also reformats `AndroidManifest.xml`
  (whitespace only); that formatting is committed so reruns are no-ops.
- Written by our step (it overwrites the tool's versions): `mipmap-*/ic_launcher_foreground.png`
  at the real 108 dp size (ldpi 81, mdpi 108, hdpi 162, xhdpi 216, xxhdpi 324, xxxhdpi 432 px),
  rendered from the 1024 master; `mipmap-anydpi-v26/ic_launcher.xml` and `ic_launcher_round.xml`
  (plain adaptive icons, no inset); `values/ic_launcher_background.xml` (the sky colour). It deletes
  the tool's per-density `ic_launcher_background.png` files, which nothing references.

Why: the tool writes 192 px layers (xxxhdpi) wrapped in a 16.7% inset, which Android stretches to
288 px (soft). Layout of our layer: it is 108 dp, the launcher shows the central 72 dp (66 dp safe
circle), so the artwork occupies the central two thirds of the layer with its sky feathered to
transparent before the art's edge, over the flat background colour. The rider sits well inside the
safe circle; a small cloud near the top-right can touch the circular mask.

## `public/splash-bg.png`

Re-encoded once (not part of `icons:render`; it is not derived from the icon). The original was
1080x2048 RGBA with a fully opaque alpha channel (3,200,866 bytes). Reproduce from
`git show origin/dev:public/splash-bg.png > old.png`:

```
node -e "require('sharp')('old.png').removeAlpha().png({palette:true,quality:95,dither:0.5,effort:10}).toFile('public/splash-bg.png')"
```

Result: 1,353,881 bytes, 8-bit palette, mean per-channel difference 0.69 from the original.
