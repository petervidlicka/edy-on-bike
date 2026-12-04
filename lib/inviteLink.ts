/**
 * Multiplayer invite links: build `https://play.edyonbike.com/multiplayer?room=CODE` for a
 * friend room, and read a room code back out of a query string. Pure functions so the
 * lobby, the page and the tests share one definition of "a code that is safe to use".
 */
import { FRIEND_CODE_LENGTH, ROOM_CODE_CHARS, isFriendRoomCode } from "@/game/multiplayer/protocol";

/**
 * Origin of the marketing website. It is the address printed on run cards and the link
 * shared with them: short, and it introduces the game to someone who has never seen it.
 * The game itself is not served here (see PLAY_ORIGIN).
 */
export const SITE_ORIGIN = "https://edyonbike.com";

/**
 * Origin the game is served from, used for links that must open the game itself (invites).
 * A constant on purpose: `window.location.origin` is `capacitor://localhost` inside the
 * native app, which no friend could open.
 */
export const PLAY_ORIGIN = "https://play.edyonbike.com";

/** Query parameter that carries the room code on the multiplayer route. */
export const ROOM_QUERY_PARAM = "room";

/**
 * Uppercases typed or pasted text and keeps only characters that can appear in a room
 * code, so stray symbols can't reach the socket URL and look-alikes (O/0, I/1) never match.
 * @param raw - Whatever the user typed or the URL held.
 * @returns At most FRIEND_CODE_LENGTH valid characters.
 */
export function toRoomCodeInput(raw: string): string {
  return Array.from(raw.toUpperCase())
    .filter((ch) => ROOM_CODE_CHARS.includes(ch))
    .join("")
    .slice(0, FRIEND_CODE_LENGTH);
}

/**
 * Builds the link a host shares so friends land on the lobby with the code filled in.
 * @param code - A friend room code.
 * @returns The absolute invite URL.
 * @throws If `code` is not a valid friend room code, so a broken link is never handed out.
 * @example buildInviteUrl("K7XM") // "https://play.edyonbike.com/multiplayer?room=K7XM"
 */
export function buildInviteUrl(code: string): string {
  if (!isFriendRoomCode(code)) throw new Error(`Not a friend room code: ${code}`);
  return `${PLAY_ORIGIN}/multiplayer?${ROOM_QUERY_PARAM}=${code}`;
}

/**
 * The address-bar URL with the invite parameter removed and everything else kept, so a
 * used invite can't pre-fill a dead code on the next mount.
 * @param pathname - `location.pathname`.
 * @param search - `location.search`.
 * @param hash - `location.hash`.
 * @returns The relative URL to put in the address bar.
 * @example urlWithoutRoom("/multiplayer", "?room=K7XM&a=1", "") // "/multiplayer?a=1"
 */
export function urlWithoutRoom(pathname: string, search: string, hash: string): string {
  const params = new URLSearchParams(search);
  params.delete(ROOM_QUERY_PARAM);
  const rest = params.toString();
  return `${pathname}${rest ? `?${rest}` : ""}${hash}`;
}

/**
 * Reads the room code from a query string. Case and surrounding spaces are forgiven;
 * anything that still isn't a valid friend code yields null.
 * @param search - `location.search`, with or without the leading "?".
 * @returns A valid friend room code, or null when absent or malformed.
 * @example parseRoomFromSearch("?room=k7xm") // "K7XM"
 */
export function parseRoomFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get(ROOM_QUERY_PARAM);
  if (raw === null) return null;
  const code = raw.trim().toUpperCase();
  return isFriendRoomCode(code) ? code : null;
}
