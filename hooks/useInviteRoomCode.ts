/**
 * Reads the `?room=` invite parameter from the address bar, once. Uses
 * `window.location.search` through useSyncExternalStore rather than `useSearchParams`,
 * which would force a Suspense boundary (and bail the route to client rendering) under
 * the static export used for the native app. The server and hydration renders see null,
 * then React swaps in the value.
 */
import { useSyncExternalStore } from "react";
import { parseRoomFromSearch, urlWithoutRoom } from "@/lib/inviteLink";

const listeners = new Set<() => void>();

/**
 * Subscribers are only woken by `consumeInvite`: the address bar itself isn't observable
 * for our own `replaceState`, and the hook re-reads `location.search` on each render and
 * after every notification, so the value is current whenever the page renders.
 */
function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

/**
 * Marks the invite as used: removes `?room=` from the address bar (keeping other params)
 * and re-renders readers so they see null. Call once a room was joined or created, so a
 * remount (Play again, reconnect, Back) can't pre-fill a dead code.
 */
export function consumeInvite(): void {
  const { pathname, search, hash } = window.location;
  const next = urlWithoutRoom(pathname, search, hash);
  if (next === `${pathname}${search}${hash}`) return;
  window.history.replaceState(window.history.state, "", next);
  listeners.forEach((listener) => listener());
}

/**
 * @returns A valid friend room code from the URL, or null (absent, malformed, used, or not yet hydrated).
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
