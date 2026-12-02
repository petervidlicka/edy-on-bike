/**
 * Pure scroll maths for the horizontal bike picker: which edges hide content (for the
 * edge fade) and where to scroll so a given card is visible. Kept DOM-free so it is testable.
 */

/** Which sides of a horizontal scroller still have content out of view. */
export interface HiddenEdges {
  start: boolean;
  end: boolean;
}

/**
 * Works out which edges of a horizontal scroller have hidden content.
 * @param scrollLeft - Current scroll offset.
 * @param clientWidth - Visible width.
 * @param scrollWidth - Total content width.
 * @param tolerance - Sub-pixel slack so rounding never leaves a phantom fade.
 * @returns Whether content is hidden before the start and/or past the end.
 * @example
 * getHiddenEdges(0, 600, 900); // { start: false, end: true }
 */
export function getHiddenEdges(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
  tolerance = 1,
): HiddenEdges {
  return {
    start: scrollLeft > tolerance,
    end: scrollLeft + clientWidth < scrollWidth - tolerance,
  };
}

/**
 * Computes the scrollLeft that centres a card in the scroller, clamped to the scrollable range.
 * Used instead of scrollIntoView, which would also scroll ancestor containers.
 * @param cardLeft - Card's offset from the scroller's content start.
 * @param cardWidth - Card width.
 * @param clientWidth - Visible width.
 * @param scrollWidth - Total content width.
 * @returns The scrollLeft to apply.
 */
export function getScrollLeftToCenter(
  cardLeft: number,
  cardWidth: number,
  clientWidth: number,
  scrollWidth: number,
): number {
  const target = cardLeft + cardWidth / 2 - clientWidth / 2;
  return Math.min(Math.max(0, scrollWidth - clientWidth), Math.max(0, target));
}
