import { describe, expect, it } from "vitest";
import { buildInviteUrl, parseRoomFromSearch, toRoomCodeInput, urlWithoutRoom } from "./inviteLink";

describe("buildInviteUrl", () => {
  it("builds the public multiplayer link", () => {
    expect(buildInviteUrl("K7XM")).toBe("https://play.edyonbike.com/multiplayer?room=K7XM");
  });
  it("refuses codes that are not friend room codes", () => {
    expect(() => buildInviteUrl("")).toThrow();
    expect(() => buildInviteUrl("k7xm")).toThrow();
    expect(() => buildInviteUrl("QP-ABCDE")).toThrow();
  });
});

describe("parseRoomFromSearch", () => {
  it("accepts a valid code with or without the question mark", () => {
    expect(parseRoomFromSearch("?room=K7XM")).toBe("K7XM");
    expect(parseRoomFromSearch("room=K7XM&x=1")).toBe("K7XM");
  });
  it("uppercases and trims", () => {
    expect(parseRoomFromSearch("?room=k7xm")).toBe("K7XM");
    expect(parseRoomFromSearch("?room=%20k7xm%20")).toBe("K7XM");
  });
  it("returns null when missing or invalid", () => {
    expect(parseRoomFromSearch("")).toBeNull();
    expect(parseRoomFromSearch("?other=K7XM")).toBeNull();
    expect(parseRoomFromSearch("?room=")).toBeNull();
    expect(parseRoomFromSearch("?room=K7X")).toBeNull();
    expect(parseRoomFromSearch("?room=K7XMA")).toBeNull();
    expect(parseRoomFromSearch("?room=K0IM")).toBeNull(); // look-alike characters
    expect(parseRoomFromSearch("?room=K7%26M")).toBeNull();
    expect(parseRoomFromSearch("?room=../../x")).toBeNull();
  });
});

describe("urlWithoutRoom", () => {
  it("drops only the room parameter", () => {
    expect(urlWithoutRoom("/multiplayer", "?room=K7XM", "")).toBe("/multiplayer");
    expect(urlWithoutRoom("/multiplayer", "?a=1&room=K7XM&b=2", "#x")).toBe("/multiplayer?a=1&b=2#x");
    expect(urlWithoutRoom("/multiplayer", "", "")).toBe("/multiplayer");
  });
});

describe("toRoomCodeInput", () => {
  it("keeps only valid characters, uppercased, capped at four", () => {
    expect(toRoomCodeInput("k7-xm!zz")).toBe("K7XM");
    expect(toRoomCodeInput("0O1I")).toBe(""); // none of O, 0, 1, I are in the alphabet
  });
});
