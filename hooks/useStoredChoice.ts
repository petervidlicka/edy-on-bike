/**
 * String-literal enum settings backed by localStorage, the sibling of `useStoredFlag`: the same
 * hydration-safe read (server and hydration see the fallback, then React swaps in the stored value),
 * the same storage-blocked handling and the same cross-component / cross-tab sync.
 */
import { useCallback, useSyncExternalStore } from "react";
import { notify, subscribeKey } from "./useStoredFlag";

/**
 * Narrows a raw stored string to one of the allowed values, so a stale or tampered entry
 * (an option removed in a later version, hand-edited storage) falls back instead of leaking through.
 * @param raw - What localStorage returned, or null when nothing is stored.
 * @param allowed - The values the setting may take.
 * @param fallback - Used when `raw` is null or not allowed.
 * @returns A member of `allowed`.
 */
export function parseChoice<T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.find((value) => value === raw) ?? fallback;
}

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    return parseChoice(localStorage.getItem(key), allowed, fallback);
  } catch {
    // Storage blocked (private mode, disabled): behave as if nothing was saved
    return fallback;
  }
}

/**
 * A persisted multiple-choice setting.
 * @param key - localStorage key.
 * @param allowed - Allowed values; keep it a module-level constant so its identity is stable.
 * @param fallback - Value used on the server, during hydration, when nothing is stored and when the stored value is unknown.
 * @returns `[value, setValue]`; setting saves immediately and updates every subscriber of that key.
 * @example
 * const [mode, setMode] = useStoredChoice("edy-control-mode", CONTROL_MODES, "dpad");
 */
export function useStoredChoice<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): [T, (next: T) => void] {
  const subscribe = useCallback((onChange: () => void) => subscribeKey(key, onChange), [key]);
  const value = useSyncExternalStore(
    subscribe,
    () => read(key, allowed, fallback),
    () => fallback,
  );
  const setValue = useCallback(
    (next: T) => {
      try {
        localStorage.setItem(key, next);
      } catch (error) {
        // Not saving is fine, but the choice then can't take effect either: say so once
        console.warn("Could not save setting", key, error);
        return;
      }
      notify(key);
    },
    [key],
  );
  return [value, setValue];
}
