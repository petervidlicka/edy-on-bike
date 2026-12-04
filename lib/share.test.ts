import { afterEach, describe, expect, it, vi } from "vitest";
import { shareWith, type ShareEnv } from "./share";

const payload = { title: "Race me", url: "https://play.edyonbike.com/multiplayer?room=K7XM" };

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
    const abort = Object.assign(new Error("anything"), { name: "AbortError" });
    const e = env({ webShare: vi.fn().mockRejectedValue(abort) });
    expect(await shareWith(payload, e)).toBe("cancelled");
    expect(e.copyText).not.toHaveBeenCalled();
  });

  it("treats the native plugin's cancel message as cancelled", async () => {
    const e = env({ isNative: () => true, nativeShare: vi.fn().mockRejectedValue(new Error("Share canceled")) });
    expect(await shareWith(payload, e)).toBe("cancelled");
  });

  it("falls back to the clipboard on a real native failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const e = env({ isNative: () => true, nativeShare: vi.fn().mockRejectedValue(new Error("Error sharing item")) });
    expect(await shareWith(payload, e)).toBe("copied");
  });

  it("does not treat a message that merely contains 'cancel' as a cancel", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const native = env({ isNative: () => true, nativeShare: vi.fn().mockRejectedValue(new Error("Could not cancel the thing")) });
    expect(await shareWith(payload, native)).toBe("copied");
    const web = env({ webShare: vi.fn().mockRejectedValue(new Error("Share canceled")) });
    expect(await shareWith(payload, web)).toBe("copied");
  });

  it("treats a share already in progress as a no-op, not a clipboard fallback", async () => {
    const busy = Object.assign(new Error("busy"), { name: "InvalidStateError" });
    const web = env({ webShare: vi.fn().mockRejectedValue(busy) });
    expect(await shareWith(payload, web)).toBe("cancelled");
    expect(web.copyText).not.toHaveBeenCalled();
    const native = env({ isNative: () => true, nativeShare: vi.fn().mockRejectedValue(new Error("Can't share while sharing is in progress")) });
    expect(await shareWith(payload, native)).toBe("cancelled");
    expect(native.copyText).not.toHaveBeenCalled();
  });

  it("falls back to the clipboard when the sheet fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const e = env({ webShare: vi.fn().mockRejectedValue(new Error("boom")) });
    expect(await shareWith(payload, e)).toBe("copied");
  });

  it("fails when nothing works", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await shareWith(payload, env({ webShare: undefined, copyText: undefined }))).toBe("failed");
    const e = env({ webShare: undefined, copyText: vi.fn().mockRejectedValue(new Error("denied")) });
    expect(await shareWith(payload, e)).toBe("failed");
    expect(await shareWith({}, env({ webShare: undefined }))).toBe("failed");
  });
});

describe("shareWith an image", () => {
  const image = { blob: new Blob(["png"], { type: "image/png" }), fileName: "run.png" };
  const withImage = { title: "Edy on Bike", text: "I scored 420", url: "https://edyonbike.com", image };

  it("shares the file when the browser accepts files", async () => {
    const e = env({ canShareImage: vi.fn().mockReturnValue(true), downloadImage: vi.fn() });
    expect(await shareWith(withImage, e)).toBe("shared");
    expect(e.webShare).toHaveBeenCalledWith(withImage);
    expect(e.downloadImage).not.toHaveBeenCalled();
  });

  it("downloads the image when the browser can't share files", async () => {
    const e = env({ canShareImage: vi.fn().mockReturnValue(false), downloadImage: vi.fn() });
    expect(await shareWith(withImage, e)).toBe("downloaded");
    expect(e.downloadImage).toHaveBeenCalledWith(image);
    expect(e.webShare).not.toHaveBeenCalled();
  });

  it("downloads when there is no Web Share API at all", async () => {
    const e = env({ webShare: undefined, downloadImage: vi.fn() });
    expect(await shareWith(withImage, e)).toBe("downloaded");
  });

  it("reports a dismissed file sheet as cancelled, without downloading", async () => {
    const abort = Object.assign(new Error("dismissed"), { name: "AbortError" });
    const e = env({
      canShareImage: () => true,
      webShare: vi.fn().mockRejectedValue(abort),
      downloadImage: vi.fn(),
    });
    expect(await shareWith(withImage, e)).toBe("cancelled");
    expect(e.downloadImage).not.toHaveBeenCalled();
  });

  it("reports a real file-share failure as failed, with no surprise download", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const e = env({
      canShareImage: () => true,
      webShare: vi.fn().mockRejectedValue(new Error("boom")),
      downloadImage: vi.fn(),
    });
    expect(await shareWith(withImage, e)).toBe("failed");
    expect(e.downloadImage).not.toHaveBeenCalled();
    expect(e.copyText).not.toHaveBeenCalled();
  });

  it("asks for another tap when the browser says the user activation expired", async () => {
    const expired = Object.assign(new Error("needs a gesture"), { name: "NotAllowedError" });
    const e = env({ canShareImage: () => true, webShare: vi.fn().mockRejectedValue(expired), downloadImage: vi.fn() });
    expect(await shareWith(withImage, e)).toBe("needsTap");
    expect(e.downloadImage).not.toHaveBeenCalled();
  });

  it("asks canShare about the same payload it shares", async () => {
    const canShareImage = vi.fn().mockReturnValue(true);
    await shareWith(withImage, env({ canShareImage }));
    expect(canShareImage).toHaveBeenCalledWith(withImage);
  });

  it("falls back to the link on the clipboard when the download throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const e = env({
      webShare: undefined,
      downloadImage: vi.fn(() => {
        throw new Error("blocked");
      }),
    });
    expect(await shareWith(withImage, e)).toBe("copied");
    expect(e.copyText).toHaveBeenCalledWith(withImage.url);
  });

  it("fails when nothing can carry it", async () => {
    expect(await shareWith(withImage, env({ webShare: undefined, copyText: undefined }))).toBe("failed");
  });

  describe("in the native app", () => {
    const text = { title: withImage.title, text: withImage.text, url: withImage.url };
    const nativeEnv = (overrides: Partial<ShareEnv> = {}) =>
      env({
        isNative: () => true,
        writeNativeImage: vi.fn().mockResolvedValue("file:///cache/edy-on-bike-run.png"),
        nativeShareFile: vi.fn().mockResolvedValue(undefined),
        downloadImage: vi.fn(),
        ...overrides,
      });

    it("writes the image and shares the file with the text and link", async () => {
      const e = nativeEnv();
      expect(await shareWith(withImage, e)).toBe("shared");
      expect(e.writeNativeImage).toHaveBeenCalledWith(image);
      expect(e.nativeShareFile).toHaveBeenCalledWith(text, "file:///cache/edy-on-bike-run.png");
      expect(e.nativeShare).not.toHaveBeenCalled();
      expect(e.downloadImage).not.toHaveBeenCalled();
    });

    it("falls back to the text share when writing the file fails", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const e = nativeEnv({ writeNativeImage: vi.fn().mockRejectedValue(new Error("disk full")) });
      expect(await shareWith(withImage, e)).toBe("shared");
      expect(e.nativeShareFile).not.toHaveBeenCalled();
      expect(e.nativeShare).toHaveBeenCalledWith(text);
      expect(logged).toHaveBeenCalled();
    });

    it("falls back to the text share when the file share fails for real", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const e = nativeEnv({ nativeShareFile: vi.fn().mockRejectedValue(new Error("Error sharing item")) });
      expect(await shareWith(withImage, e)).toBe("shared");
      expect(e.nativeShare).toHaveBeenCalledWith(text);
      expect(logged).toHaveBeenCalledTimes(1);
    });

    it("treats an already-open sheet as cancelled, without a fallback", async () => {
      const e = nativeEnv({
        nativeShareFile: vi.fn().mockRejectedValue(new Error("Can't share while sharing is in progress")),
      });
      expect(await shareWith(withImage, e)).toBe("cancelled");
      expect(e.nativeShare).not.toHaveBeenCalled();
    });

    it("falls through to the clipboard when the file share and the text share both fail", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const e = nativeEnv({
        nativeShareFile: vi.fn().mockRejectedValue(new Error("Error sharing item")),
        nativeShare: vi.fn().mockRejectedValue(new Error("Error sharing item")),
      });
      expect(await shareWith(withImage, e)).toBe("copied");
      expect(e.copyText).toHaveBeenCalledWith(withImage.url);
    });

    it("opens nothing when the user has moved on during the file write", async () => {
      const e = nativeEnv();
      expect(await shareWith(withImage, e, { isStillWanted: () => false })).toBe("cancelled");
      expect(e.writeNativeImage).toHaveBeenCalled();
      expect(e.nativeShareFile).not.toHaveBeenCalled();
      expect(e.nativeShare).not.toHaveBeenCalled();
    });

    it("also skips the text fallback once the user has moved on", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      let wanted = true;
      const e = nativeEnv({
        writeNativeImage: vi.fn().mockRejectedValue(new Error("disk full")),
      });
      const result = shareWith(withImage, e, { isStillWanted: () => wanted });
      wanted = false;
      expect(await result).toBe("cancelled");
      expect(e.nativeShare).not.toHaveBeenCalled();
    });

    it("treats a dismissed file sheet as cancelled, with no text fallback", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const e = nativeEnv({ nativeShareFile: vi.fn().mockRejectedValue(new Error("Share canceled")) });
      expect(await shareWith(withImage, e)).toBe("cancelled");
      expect(e.nativeShare).not.toHaveBeenCalled();
      expect(logged).not.toHaveBeenCalled();
    });

    it("leaves text-only shares on the plain native sheet", async () => {
      const e = nativeEnv();
      expect(await shareWith(payload, e)).toBe("shared");
      expect(e.writeNativeImage).not.toHaveBeenCalled();
      expect(e.nativeShare).toHaveBeenCalledWith(payload);
    });
  });

  it("shares text and link when the native file hooks are missing", async () => {
    const e = env({ isNative: () => true, downloadImage: vi.fn() });
    expect(await shareWith(withImage, e)).toBe("shared");
    expect(e.nativeShare).toHaveBeenCalledWith({ title: withImage.title, text: withImage.text, url: withImage.url });
    expect(e.downloadImage).not.toHaveBeenCalled();
  });

  it("maps the native cancel message to cancelled", async () => {
    const e = env({ isNative: () => true, nativeShare: vi.fn().mockRejectedValue(new Error("Share canceled")) });
    expect(await shareWith(withImage, e)).toBe("cancelled");
    expect(e.copyText).not.toHaveBeenCalled();
  });
});
