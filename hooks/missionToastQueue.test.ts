/**
 * Tests for the mission toast queue rules.
 */
import { describe, expect, it } from "vitest";
import {
  advanceToasts, EMPTY_TOAST_QUEUE, enqueueToasts, finishCurrentToast, missionToastText, yieldToastLane,
} from "./missionToastQueue";

describe("mission toast queue", () => {
  it("shows toasts one at a time in order", () => {
    let state = enqueueToasts(EMPTY_TOAST_QUEUE, ["A", "B"]);
    state = advanceToasts(state, false);
    expect(state.current).toBe(missionToastText("A"));
    expect(advanceToasts(state, false)).toBe(state);
    state = advanceToasts(finishCurrentToast(state), false);
    expect(state.current).toBe(missionToastText("B"));
  });

  it("shows nothing while the lane is held", () => {
    const state = enqueueToasts(EMPTY_TOAST_QUEUE, ["A"]);
    expect(advanceToasts(state, true).current).toBeNull();
  });

  it("puts a yielded toast back at the front", () => {
    const shown = advanceToasts(enqueueToasts(EMPTY_TOAST_QUEUE, ["A", "B"]), false);
    const yielded = yieldToastLane(shown);
    expect(yielded.current).toBeNull();
    expect(yielded.queue).toEqual([missionToastText("A"), missionToastText("B")]);
  });
});
