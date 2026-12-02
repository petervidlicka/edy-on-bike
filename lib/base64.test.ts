import { describe, expect, it } from "vitest";
import { blobToBase64, bytesToBase64 } from "./base64";

const bytes = (text: string) => new Uint8Array(Array.from(text, (c) => c.charCodeAt(0)));

describe("bytesToBase64", () => {
  it("matches the standard encoding for every padding length", () => {
    expect(bytesToBase64(bytes(""))).toBe("");
    expect(bytesToBase64(bytes("f"))).toBe("Zg==");
    expect(bytesToBase64(bytes("fo"))).toBe("Zm8=");
    expect(bytesToBase64(bytes("foo"))).toBe("Zm9v");
    expect(bytesToBase64(bytes("foobar"))).toBe("Zm9vYmFy");
  });

  it("encodes high bytes and large inputs like Buffer does", () => {
    const data = new Uint8Array(100_000).map((_, i) => (i * 31) % 256);
    expect(bytesToBase64(data)).toBe(Buffer.from(data).toString("base64"));
  });
});

describe("blobToBase64", () => {
  it("encodes a blob's bytes", async () => {
    expect(await blobToBase64(new Blob(["foobar"], { type: "image/png" }))).toBe("Zm9vYmFy");
  });
});
