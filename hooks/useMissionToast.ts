/**
 * Queue for the in-run "Mission complete" toast: one toast at a time, so two missions finished
 * together read one after the other, and a hold-back flag so it never shares the screen lane
 * with the bike-unlock toast (that one wins; a toast it cut short comes back afterwards).
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** How long each toast stays on screen. */
const TOAST_MS = 2500;

/** Text of the toast for a mission. */
export function missionToastText(title: string): string {
  return `Mission complete: ${title}`;
}

/** Handle returned by `useMissionToast`. */
export interface MissionToastHandle {
  /** Text to show, or null when nothing is showing. */
  message: string | null;
  /** Queues toasts for the given mission titles. */
  enqueue: (titles: readonly string[]) => void;
  /** Drops the visible toast and everything queued (the run ended). */
  clear: () => void;
}

/**
 * @param held - True while another toast occupies the lane; the visible toast goes back to the
 *   front of the queue and nothing new is shown until this is false again.
 * @returns The text to show plus `enqueue` and `clear`.
 * @example
 * const toast = useMissionToast(unlockToast !== null);
 * toast.enqueue(["Land a backflip"]);
 */
export function useMissionToast(held: boolean): MissionToastHandle {
  const [message, setMessage] = useState<string | null>(null);
  const queueRef = useRef<string[]>([]);
  const currentRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldRef = useRef(held);
  // Held in a ref so the timer can chain into the next toast without a dependency loop
  const pumpRef = useRef<() => void>(() => {});

  useEffect(() => {
    pumpRef.current = () => {
      if (timerRef.current || heldRef.current) return;
      const next = queueRef.current.shift();
      if (next === undefined) return;
      currentRef.current = next;
      setMessage(next);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        currentRef.current = null;
        setMessage(null);
        pumpRef.current();
      }, TOAST_MS);
    };
  }, []);

  useEffect(() => {
    heldRef.current = held;
    if (!held) {
      pumpRef.current();
      return;
    }
    // Yield the lane: put the visible toast back so it is shown in full later
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (currentRef.current !== null) {
      queueRef.current.unshift(currentRef.current);
      currentRef.current = null;
      setMessage(null);
    }
  }, [held]);

  const enqueue = useCallback((titles: readonly string[]) => {
    queueRef.current.push(...titles.map(missionToastText));
    pumpRef.current();
  }, []);

  const clear = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    queueRef.current = [];
    currentRef.current = null;
    setMessage(null);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return { message, enqueue, clear };
}
