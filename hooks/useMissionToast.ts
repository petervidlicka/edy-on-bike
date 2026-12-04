/**
 * React side of the in-run "Mission complete" toast: runs the timers for the pure queue in
 * `missionToastQueue`, and holds the toast back while another toast occupies the screen lane
 * (the bike-unlock toast wins; a toast it cut short comes back afterwards).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  advanceToasts,
  EMPTY_TOAST_QUEUE,
  enqueueToasts,
  finishCurrentToast,
  yieldToastLane,
  type ToastQueue,
} from "./missionToastQueue";

/** How long each toast stays on screen. */
const TOAST_MS = 2500;

/** Handle returned by `useMissionToast`. */
export interface MissionToastHandle {
  /** Text to show, or null when nothing is showing. */
  message: string | null;
  /** Queues toasts for the given mission titles. */
  enqueue: (titles: readonly string[]) => void;
  /** Drops the visible toast and everything queued (the run ended or stopped counting). */
  clear: () => void;
}

/**
 * @param held - True while another toast occupies the lane.
 * @returns The text to show plus `enqueue` and `clear`.
 * @example
 * const toast = useMissionToast(unlockToast !== null);
 * toast.enqueue(["Land a backflip"]);
 */
export function useMissionToast(held: boolean): MissionToastHandle {
  const [message, setMessage] = useState<string | null>(null);
  const queueRef = useRef<ToastQueue>(EMPTY_TOAST_QUEUE);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldRef = useRef(held);
  // Held in a ref so the timer can chain into the next toast without a dependency loop
  const pumpRef = useRef<() => void>(() => {});

  useEffect(() => {
    pumpRef.current = () => {
      const next = advanceToasts(queueRef.current, heldRef.current);
      if (next === queueRef.current) return;
      queueRef.current = next;
      setMessage(next.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        queueRef.current = finishCurrentToast(queueRef.current);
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
    if (queueRef.current.current === null) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    queueRef.current = yieldToastLane(queueRef.current);
    setMessage(null);
  }, [held]);

  const enqueue = useCallback((titles: readonly string[]) => {
    queueRef.current = enqueueToasts(queueRef.current, titles);
    pumpRef.current();
  }, []);

  const clear = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    queueRef.current = EMPTY_TOAST_QUEUE;
    setMessage(null);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return { message, enqueue, clear };
}
