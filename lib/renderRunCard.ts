/**
 * Draws the run card to a PNG. Browser-only (it needs a canvas and `document.fonts`) and
 * only ever called from the Share click, so nothing here runs at module load or render.
 *
 * Size: 1200x630, the 1.91:1 landscape that link previews and social feeds crop to, so
 * the card is not letterboxed or cut. The canvas is sized in real pixels and never scaled
 * by devicePixelRatio, so every device produces the same image.
 */
import { drawSkinPreview } from "@/game/rendering/PlayerRenderer";
import type { SkinDefinition } from "@/game/types";
import { color } from "@/components/ui/tokens";
import { traceRoundRect } from "@/game/rendering/drawHelpers";
import { biomeEnvironment, pickInk, type RunCardContent } from "./runCard";

/** Card size in pixels. */
export const RUN_CARD_WIDTH = 1200;
export const RUN_CARD_HEIGHT = 630;

const PAD = 72;
const GROUND_TOP = 520;
/** Widest the left-hand text may be: the gap between the margin and the bike panel at x=700. */
const TEXT_MAX_WIDTH = 700 - PAD - 28;
const FALLBACK_FONT = "'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif";

/** Reads a next/font family stack from the CSS variable on `<body>`, with a safe fallback. */
function fontStack(variable: string): string {
  const family = getComputedStyle(document.body).getPropertyValue(variable).trim();
  return family ? `${family}, ${FALLBACK_FONT}` : FALLBACK_FONT;
}

/**
 * Waits until the card's web fonts are usable, so text isn't drawn in a fallback face.
 * A font that fails to load is logged and the fallback stack is used: the card is still
 * worth sharing.
 */
async function loadCardFonts(display: string, body: string): Promise<void> {
  try {
    await Promise.all([document.fonts.load(`600 64px ${display}`), document.fonts.load(`700 32px ${body}`)]);
    await document.fonts.ready;
  } catch (error) {
    console.warn("[runCard] Fonts did not load, drawing with fallbacks", error);
  }
}

/** Rounded-rect path from arcs: `ctx.roundRect` is missing from the iOS 15 WebView. */
const roundedRect = traceRoundRect;

/** Draws the selected bike on its own canvas (the preview code clears what it draws on) and returns it. */
function drawBike(skin: SkinDefinition, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't draw the bike");
  drawSkinPreview(ctx, skin, w, h);
  return canvas;
}

/** Sky, then the biome's ground and road along the bottom. */
function drawScenery(ctx: CanvasRenderingContext2D, content: RunCardContent): { ink: string } {
  const { palette } = biomeEnvironment(content.biome);
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND_TOP);
  sky.addColorStop(0, palette.sky);
  sky.addColorStop(1, palette.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, RUN_CARD_WIDTH, RUN_CARD_HEIGHT);

  ctx.fillStyle = palette.ground;
  ctx.fillRect(0, GROUND_TOP, RUN_CARD_WIDTH, RUN_CARD_HEIGHT - GROUND_TOP);
  ctx.fillStyle = palette.road;
  ctx.fillRect(0, GROUND_TOP + 28, RUN_CARD_WIDTH, RUN_CARD_HEIGHT - GROUND_TOP - 28);
  ctx.fillStyle = palette.roadLine;
  for (let x = 24; x < RUN_CARD_WIDTH; x += 120) ctx.fillRect(x, GROUND_TOP + 66, 56, 6);

  return { ink: pickInk(palette.sky, palette.skyBottom) };
}

function drawText(
  ctx: CanvasRenderingContext2D,
  content: RunCardContent,
  fonts: { display: string; body: string },
  ink: string,
): void {
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = ink;

  ctx.font = `600 44px ${fonts.display}`;
  ctx.fillText("EDY ON BIKE", PAD, PAD + 36);

  ctx.font = `700 26px ${fonts.body}`;
  ctx.fillText("SCORE", PAD, 168);

  // Text must stay left of the bike panel even for a 7-digit score
  ctx.font = `600 170px ${fonts.display}`;
  ctx.fillText(content.scoreText, PAD - 6, 305, TEXT_MAX_WIDTH);

  // Everything stays above the horizon (GROUND_TOP) with room to spare
  let y = 356;
  if (content.badge) {
    ctx.font = `700 28px ${fonts.body}`;
    const w = ctx.measureText(content.badge).width + 44;
    ctx.fillStyle = color.warnBg;
    roundedRect(ctx, PAD, y - 34, w, 52, 26);
    ctx.fill();
    ctx.fillStyle = color.warnInk;
    ctx.fillText(content.badge, PAD + 22, y + 2);
    ctx.fillStyle = ink;
    y += 56;
  }

  ctx.font = `700 34px ${fonts.body}`;
  for (const line of content.highlights) {
    ctx.fillText(line, PAD, y, TEXT_MAX_WIDTH);
    y += 46;
  }

  ctx.font = `600 36px ${fonts.display}`;
  // On a navy pill, because the biome ground can be snow-white or road-dark
  const siteW = ctx.measureText(content.siteLabel).width + 56;
  ctx.fillStyle = color.navy;
  roundedRect(ctx, RUN_CARD_WIDTH - PAD - siteW, RUN_CARD_HEIGHT - 110, siteW, 66, 33);
  ctx.fill();
  ctx.fillStyle = color.white;
  ctx.fillText(content.siteLabel, RUN_CARD_WIDTH - PAD - siteW + 28, RUN_CARD_HEIGHT - 66);
}

/** The bike on a soft panel, with the skin's name underneath. */
function drawRider(
  ctx: CanvasRenderingContext2D,
  content: RunCardContent,
  skin: SkinDefinition,
  fonts: { display: string; body: string },
  ink: string,
): void {
  const panel = { x: 700, y: 100, w: 428, h: 360 };
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  roundedRect(ctx, panel.x, panel.y, panel.w, panel.h, 36);
  ctx.fill();

  // The preview code fits the bike to the canvas and lets the rider's head run past the top of that
  // fit box, so a square canvas (taller than the bike needs) leaves the room that keeps the head whole.
  const bikeSize = 300;
  ctx.drawImage(drawBike(skin, bikeSize, bikeSize), panel.x + (panel.w - bikeSize) / 2, panel.y + 12);

  ctx.fillStyle = ink;
  ctx.font = `700 30px ${fonts.body}`;
  ctx.textAlign = "center";
  ctx.fillText(content.skinName, panel.x + panel.w / 2, panel.y + panel.h - 40);
  ctx.textAlign = "left";
}

/**
 * Renders the run card. Waits for the web fonts first.
 * @param content - From `buildRunCard`.
 * @param skin - The bike to draw, drawn with the game's own rider renderer.
 * @returns A 1200x630 PNG.
 * @throws Error with a user-presentable message if the canvas or PNG encoding is unavailable.
 * @example
 * const blob = await renderRunCard(buildRunCard(input), skin);
 */
export async function renderRunCard(content: RunCardContent, skin: SkinDefinition): Promise<Blob> {
  const fonts = { display: fontStack("--font-fredoka"), body: fontStack("--font-nunito") };
  await loadCardFonts(fonts.display, fonts.body);

  const canvas = document.createElement("canvas");
  canvas.width = RUN_CARD_WIDTH;
  canvas.height = RUN_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't create the image");

  const { ink } = drawScenery(ctx, content);
  drawText(ctx, content, fonts, ink);
  drawRider(ctx, content, skin, fonts, ink);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't create the image"))), "image/png");
  });
}
