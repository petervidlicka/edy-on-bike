/**
 * Base64 encoding of binary data without DOM APIs, so it is unit-testable in Node. The
 * native file plugin takes images as base64 strings; a hand-rolled encoder also avoids
 * the `String.fromCharCode(...bytes)` argument-limit trap on large images.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * @param bytes - Raw bytes.
 * @returns Standard (padded) base64 text.
 * @example
 * bytesToBase64(new Uint8Array([72, 105])); // "SGk="
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out.push(
      ALPHABET[b0 >> 2],
      ALPHABET[((b0 & 3) << 4) | (b1 >> 4)],
      i + 1 < bytes.length ? ALPHABET[((b1 & 15) << 2) | (b2 >> 6)] : "=",
      i + 2 < bytes.length ? ALPHABET[b2 & 63] : "=",
    );
  }
  return out.join("");
}

/**
 * @param blob - Any blob (the rendered run card).
 * @returns Its contents as base64 text, without a data-URL prefix.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}
