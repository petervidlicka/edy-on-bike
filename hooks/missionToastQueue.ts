/**
 * Pure queue rules for the "Mission complete" toast: one toast at a time, first come first
 * shown, and a toast that has to yield the screen lane goes back to the front. The hook owns the
 * timers; these functions only decide what is shown and what waits.
 */

/** What is showing and what waits. */
export interface ToastQueue {
  readonly current: string | null;
  readonly queue: readonly string[];
}

/** Nothing showing, nothing waiting. */
export const EMPTY_TOAST_QUEUE: ToastQueue = { current: null, queue: [] };

/** Text of the toast for a mission. */
export function missionToastText(title: string): string {
  return `Mission complete: ${title}`;
}

/** Adds toasts for the given mission titles at the back of the queue. */
export function enqueueToasts(state: ToastQueue, titles: readonly string[]): ToastQueue {
  return { ...state, queue: [...state.queue, ...titles.map(missionToastText)] };
}

/** Shows the next waiting toast, unless one is showing, the lane is held or nothing waits. */
export function advanceToasts(state: ToastQueue, held: boolean): ToastQueue {
  if (held || state.current !== null || state.queue.length === 0) return state;
  const [next, ...rest] = state.queue;
  return { current: next, queue: rest };
}

/** The showing toast timed out. */
export function finishCurrentToast(state: ToastQueue): ToastQueue {
  return { ...state, current: null };
}

/** The lane is needed elsewhere: the showing toast goes back to the front to be shown in full later. */
export function yieldToastLane(state: ToastQueue): ToastQueue {
  return state.current === null ? state : { current: null, queue: [state.current, ...state.queue] };
}
