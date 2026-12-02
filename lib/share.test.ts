import { afterEach, describe, expect, it, vi } from "vitest";
import { shareWith, type ShareEnv } from "./share";

const payload = { title: "Race me", url: "https://edyonbike.com/multiplayer?room=K7XM" };

function env(overrides: Partial<ShareEnv> = {}): ShareEnv {
  return {
    isNative: () => false,
    nativeShare: vi.fn().mockResolvedValue(undefined),
    webShare: vi.fn().mockResolvedValue(undefined),
    copyText: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

afterEach(() => vi.restoreAllMocks());

describe("shareWith", () => {
  it("uses the native plugin in the app, not the web API", async () => {
    const e = env({ isNative: () => true });
    expect(await shareWith(payload, e)).toBe("shared");
    expect(e.nativeShare).toHaveBeenCalledWith(payload);
    expect(e.webShare).not.toHaveBeenCalled();
  });

  it("uses the Web Share API in a browser", async () => {
    const e = env();
    expect(await shareWith(payload, e)).toBe("shared");
    expect(e.webShare).toHaveBeenCalledWith(payload);
    expect(e.copyText).not.toHaveBeenCalled();
  });

  it("copies the URL when the browser has no share API", async () => {
    const e = env({ webShare: undefined });
    expect(await shareWith(payload, e)).toBe("copied");
    expect(e.copyText).toHaveBeenCalledWith(payload.url);
  });

  it("copies the text when there is no URL", async () => {
    const e = env({ webShare: undefined });
    expect(await shareWith({ text: "hi" }, e)).toBe("copied");
    expect(e.copyText).toHaveBeenCalledWith("hi");
  });

  it("treats a dismissed sheet as cancelled, without falling back", async () => {
    const abort = Object.assign(new Error("Share canceled"), { name: "AbortError" });
    const e = env({ webShare: vi.fn().mockRejectedValue(abort) });
    expect(await shareWith(payload, e)).toBe("cancelled");
    expect(e.copyText).not.toHaveBeenCalled();
  });

  it("treats the native plugin's cancel message as cancelled", async () => {
    const e = env({ isNative: () => true, nativeShare: vi.fn().mockRejectedValue(new Error("Share canceled")) });
    expect(await shareWith(payload, e)).toBe("cancelled");
  });

  it("falls back to the clipboard when the sheet fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const e = env({ webShare: vi.fn().mockRejectedValue(new Error("boom")) });
    expect(await shareWith(payload, e)).toBe("copied");
  });

  it("fails when nothing works", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await shareWith(payload, env({ webShare: undefined, copyText: undefined }))).toBe("failed");
    const e = env({ webShare: undefined, copyText: vi.fn().mockRejectedValue(new Error("denied")) });
    expect(await shareWith(payload, e)).toBe("failed");
    expect(await shareWith({}, env({ webShare: undefined }))).toBe("failed");
  });
});
