import { describe, expect, it } from "vitest";
import { MATCHMAKER_NAME, isAllowedOrigin, isKnownInstance } from "./access";

describe("isAllowedOrigin", () => {
  it("allows the hosted game, its Vercel previews and the native apps", () => {
    expect(isAllowedOrigin("https://play.edyonbike.com")).toBe(true);
    expect(isAllowedOrigin("https://edy-on-bike-rbp4ijuj1-yolkstudio.vercel.app")).toBe(true);
    expect(isAllowedOrigin("https://edy-on-bike-git-fix-security-audit-yolkstudio.vercel.app")).toBe(true);
    expect(isAllowedOrigin("capacitor://localhost")).toBe(true);
    expect(isAllowedOrigin("https://localhost")).toBe(true);
  });

  it("allows local development on loopback and private networks", () => {
    expect(isAllowedOrigin("http://localhost:3000")).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:3000")).toBe(true);
    expect(isAllowedOrigin("http://192.168.0.5:3000")).toBe(true);
    expect(isAllowedOrigin("http://10.0.0.12:3000")).toBe(true);
    expect(isAllowedOrigin("http://172.20.1.4:3000")).toBe(true);
  });

  it("refuses other sites, look-alikes and a missing Origin", () => {
    expect(isAllowedOrigin(null)).toBe(false);
    expect(isAllowedOrigin("")).toBe(false);
    expect(isAllowedOrigin("https://example.com")).toBe(false);
    expect(isAllowedOrigin("https://edyonbike.com")).toBe(false);
    expect(isAllowedOrigin("https://play.edyonbike.com.evil.com")).toBe(false);
    expect(isAllowedOrigin("http://play.edyonbike.com")).toBe(false);
    expect(isAllowedOrigin("https://edy-on-bike-abc-otherteam.vercel.app")).toBe(false);
    expect(isAllowedOrigin("https://edy-on-bike-x-yolkstudio.vercel.app.evil.com")).toBe(false);
    expect(isAllowedOrigin("https://localhost.evil.com")).toBe(false);
    expect(isAllowedOrigin("http://localhost.evil.com")).toBe(false);
    expect(isAllowedOrigin("http://172.32.0.1:3000")).toBe(false);
    expect(isAllowedOrigin("http://8.8.8.8")).toBe(false);
  });
});

describe("isKnownInstance", () => {
  it("accepts room codes on rooms and only the global matchmaker", () => {
    expect(isKnownInstance("Race", "K7XM")).toBe(true);
    expect(isKnownInstance("Race", "QK7XM2")).toBe(true);
    expect(isKnownInstance("Matchmaker", MATCHMAKER_NAME)).toBe(true);
  });

  it("refuses made-up instance names and unknown classes", () => {
    expect(isKnownInstance("Race", "k7xm")).toBe(false);
    expect(isKnownInstance("Race", "global")).toBe(false);
    expect(isKnownInstance("Race", "ABCDEFGH")).toBe(false);
    expect(isKnownInstance("Matchmaker", "global2")).toBe(false);
    expect(isKnownInstance("Matchmaker", "K7XM")).toBe(false);
    expect(isKnownInstance("Other", "global")).toBe(false);
  });
});
