/**
 * Unit tests for the credit data helpers: the Uppbeat credit line must keep Uppbeat's required format.
 */
import { describe, expect, it } from "vitest";
import { UPPBEAT_TRACKS, formatUppbeatCreditLine } from "./credits";

describe("formatUppbeatCreditLine", () => {
  it("uses Uppbeat's credit format", () => {
    expect(formatUppbeatCreditLine(UPPBEAT_TRACKS[0])).toBe("Music: 'Isle Of Tiles' by Ian Aisling on #Uppbeat");
    expect(formatUppbeatCreditLine(UPPBEAT_TRACKS[1])).toBe("Music: 'Tank Tank' by Ian Aisling on #Uppbeat");
  });
});
