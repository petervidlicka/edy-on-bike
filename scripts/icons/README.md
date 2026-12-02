# App icon pipeline

Every app icon and splash image is derived from one source file:
`assets/original/icon-original-512.jpg` (a 512 px JPEG with white rounded corners baked in).

## Run

```
npm run icons:render   # rebuilds the PNGs below from the source (needs only node + sharp)
npm run cap:assets     # turns assets/ into the native iOS/Android resources
```

`scripts/icons/prepare-original.mjs` explains each processing step in its header: it fills the
white corners with sky colour so the art is full-bleed (iOS applies its own corner mask),
cleans JPEG noise, upscales to 1024 px, and derives everything else from that master.

## Outputs

| File | Size | Notes |
| --- | --- | --- |
| `assets/icon-only.png` | 1024 | opaque, full-bleed (iOS icon source) |
| `assets/icon-background.png` | 1024 | opaque flat sky colour (Android adaptive) |
| `assets/icon-foreground.png` | 1024 | transparent; rider inside the central 66%, edges feathered |
| `assets/splash.png`, `splash-dark.png` | 2732 | `#18181b` with the icon as a rounded tile (28% wide) |
| `public/icon-512x512.png`, `public/icon-192x192.png` | 512, 192 | PWA icons (`app/manifest.ts`) |
| `app/icon.png`, `app/apple-icon.png` | 512, 180 | Next.js favicon and touch icon |

To change the artwork, replace the source JPEG and re-run both commands.
