/**
 * Reads the `?room=` invite parameter from the address bar. Uses `window.location.search`
 * through useSyncExternalStore rather than `useSearchParams`, which would force a Suspense
 * boundary (and bail the route to client rendering) under the static export used for the
 * native app. The server and hydration renders see null, then React swaps in the value.
 */
import { useSyncExternalStore } from "react";
import { parseRoomFromSearch } from "@/lib/inviteLink";

/** The query can't change without a navigation, which remounts the page, so nothing to subscribe to. */
function subscribe(): () => void {
  return () => {};
}

/**
 * @returns A valid friend room code from the URL, or null (absent, malformed, or not yet hydrated).
 * @example
 * const invitedCode = useInviteRoomCode();
 */
export function useInviteRoomCode(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => parseRoomFromSearch(window.location.search),
    () => null,
  );
}
