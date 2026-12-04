/**
 * Who may open a socket to the multiplayer Worker, decided in index.ts before a request
 * reaches (and so creates) a Durable Object. Pure functions so the rules are unit-tested.
 *
 * The Origin check keeps other websites from using the server from their visitors'
 * browsers. It is not authentication: a script outside a browser can send any Origin, and
 * the per-socket, per-room and per-IP limits in the Durable Objects still apply to it.
 */
import { isFriendRoomCode, isQuickPlayCode } from "../game/multiplayer/protocol";

/** The one matchmaker instance clients use (lib/multiplayerConfig.ts `matchmakerUrl`). */
export const MATCHMAKER_NAME = "global";

/** Exact origins of the hosted game and the native apps (iOS capacitor://, Android https://). */
const ALLOWED_ORIGINS = new Set([
  "https://play.edyonbike.com",
  "capacitor://localhost",
  "https://localhost",
]);

/**
 * Vercel preview deployments of this project. The `-yolkstudio` team suffix is what keeps
 * other Vercel accounts out: they can pick any project name, but not our team slug.
 */
const VERCEL_PREVIEW_ORIGIN = /^https:\/\/edy-on-bike-[a-z0-9-]+-yolkstudio\.vercel\.app$/;

/**
 * Local development, including a phone on the same Wi-Fi: plain http on localhost,
 * loopback or a private (RFC 1918) address, any port.
 */
const LOCAL_DEV_ORIGIN =
  /^http:\/\/(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d{1,5})?$/;

/**
 * Whether a socket from this page origin may connect. A missing Origin is refused: every
 * browser and both native web views send one, so only non-browser tools leave it out.
 * @param origin - The request's Origin header, or null when absent.
 * @returns True for the game's own pages (production, previews, native apps, local dev).
 * @example isAllowedOrigin("https://play.edyonbike.com") // true
 * @example isAllowedOrigin("https://example.com") // false
 */
export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  return ALLOWED_ORIGINS.has(origin) || VERCEL_PREVIEW_ORIGIN.test(origin) || LOCAL_DEV_ORIGIN.test(origin);
}

/**
 * Whether a Durable Object name is one our clients can produce. Every distinct name is a
 * separate instance with its own per-IP limits, so made-up names would let a caller spread
 * across instances to slip past those limits and run up Durable Object usage.
 * @param className - The binding's class, from PartyServer's lobby.
 * @param name - The instance name from the URL (room code, or "global" for the matchmaker).
 * @returns True for valid room codes on rooms and "global" on the matchmaker.
 */
export function isKnownInstance(className: string, name: string): boolean {
  switch (className) {
    case "Race":
      return isFriendRoomCode(name) || isQuickPlayCode(name);
    case "Matchmaker":
      return name === MATCHMAKER_NAME;
    default:
      return false;
  }
}
