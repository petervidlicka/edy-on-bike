/**
 * Sharing with a fallback chain: the native share sheet in the Capacitor app, the Web
 * Share API in browsers that have it, and a clipboard copy of the link otherwise. A
 * payload may also carry an image (the run card): browsers share it as a file or save it
 * as a download; the app writes it to the cache directory and shares the file. The
 * decision logic takes its environment as an argument so it can be tested without a
 * DOM; `share()` wires in the real one. The plugins are imported lazily like haptics.
 */
import { isNative } from "./platform";
import { blobToBase64 } from "./base64";

/** An image to share alongside the text (the run card). */
export interface ShareImage {
  blob: Blob;
  /** Used for the shared file and for the download fallback, e.g. "edy-on-bike-run.png". */
  fileName: string;
}

/** What to share. At least one field should be set. */
export interface SharePayload {
  title?: string;
  text?: string;
  url?: string;
  /**
   * Optional picture. Browsers share it as a file, or download it when they can't; the
   * native app shares it as a file from the cache directory, and falls back to text and
   * URL only if that fails.
   */
  image?: ShareImage;
}

/** A payload that never carries an image, so its share can't end in "downloaded". */
export type TextSharePayload = Omit<SharePayload, "image"> & { image?: undefined };

/**
 * What happened, so the UI can say so: "shared" (a share sheet completed), "copied"
 * (fell back to the clipboard), "cancelled" (the user dismissed the sheet; not an error),
 * "failed" (nothing worked), "downloaded" (the browser has no file sharing, so it saved the
 * image instead), "needsTap" (the browser refused the share sheet because the tap that
 * started it had expired, e.g. after slow image work: ask the user to tap again). A share
 * attempted while another sheet is open is also "cancelled": it is a no-op, not a reason
 * to fall back to the clipboard.
 */
export type ShareResult = "shared" | "copied" | "cancelled" | "failed" | "downloaded" | "needsTap";

/** The results a text-only share can end in ("downloaded" and "needsTap" only happen to images). */
export type TextShareResult = Exclude<ShareResult, "downloaded" | "needsTap">;

/** Per-call options. */
export interface ShareOptions {
  /**
   * Asked right before a native image share opens its sheet (after the slow file write):
   * return false if the user has moved on (e.g. restarted the game), and the share
   * ends as "cancelled" without opening anything.
   */
  isStillWanted?: () => boolean;
}

/** The environment `shareWith` depends on; injected so tests can fake each branch. */
export interface ShareEnv {
  isNative: () => boolean;
  /** Opens the native sheet via the Capacitor plugin. */
  nativeShare: (payload: TextSharePayload) => Promise<void>;
  /** Writes the image to the app's cache directory and resolves with its `file://` URI. */
  writeNativeImage?: (image: ShareImage) => Promise<string>;
  /** Opens the native sheet with a file attached (plus the payload's text and link). */
  nativeShareFile?: (payload: TextSharePayload, fileUri: string) => Promise<void>;
  /** Web Share API, or undefined where the browser lacks it. Receives the image, if any. */
  webShare?: (payload: SharePayload) => Promise<void>;
  /** Clipboard write, or undefined where unavailable (insecure contexts). */
  copyText?: (text: string) => Promise<void>;
  /** Whether the browser's share sheet accepts this exact payload with its image as a file (`navigator.canShare`). */
  canShareImage?: (payload: SharePayload) => boolean;
  /** Saves the image through the browser's download; throws if it can't. */
  downloadImage?: (image: ShareImage) => void;
}

/** Exact messages @capacitor/share 8.0.3 rejects with on iOS and Android (real failures say "Error sharing item"). */
const NATIVE_CANCELLED = "Share canceled";
const NATIVE_IN_PROGRESS = "Can't share while sharing is in progress";

/**
 * Whether a rejection means "nothing to report": the user dismissed the sheet, or a sheet
 * is already open (a double tap). The second case is reported as cancelled too, so it
 * doesn't fall back to the clipboard and flash "Link copied" over the first sheet.
 * Web: AbortError (dismissed) / InvalidStateError (already sharing). Native: exact messages.
 */
function isSilentDismissal(error: unknown, native: boolean): boolean {
  if (!(error instanceof Error)) return false;
  if (native) return error.message === NATIVE_CANCELLED || error.message === NATIVE_IN_PROGRESS;
  return error.name === "AbortError" || error.name === "InvalidStateError";
}

/** What to put on the clipboard when sharing isn't available: the link, else the text. */
function clipboardText(payload: TextSharePayload): string | null {
  return payload.url ?? payload.text ?? null;
}

/** The payload without its image, for channels that can only carry text. */
function withoutImage({ title, text, url }: SharePayload): TextSharePayload {
  return { title, text, url };
}

/** Runs one share sheet; "shared", "cancelled", or null when it failed for real. */
async function trySheet<P>(
  sheet: (payload: P) => Promise<void>,
  payload: P,
  native: boolean,
): Promise<"shared" | "cancelled" | null> {
  try {
    await sheet(payload);
    return "shared";
  } catch (error) {
    if (isSilentDismissal(error, native)) return "cancelled";
    console.error("[share] Share sheet failed", error);
    return null;
  }
}

/** Copies the payload's link or text; null when there is nothing to copy or copying failed. */
async function tryClipboard(payload: TextSharePayload, env: ShareEnv): Promise<"copied" | null> {
  const text = clipboardText(payload);
  if (text === null || !env.copyText) return null;
  try {
    await env.copyText(text);
    return "copied";
  } catch (error) {
    console.error("[share] Copying to the clipboard failed", error);
    return null;
  }
}

/**
 * Image shares. Browser with file sharing: the file goes through the share sheet, and a
 * failure there is reported as such (never turned into a surprise download); an expired
 * tap is "needsTap". Browser without file sharing: a download. Native app: the file goes
 * through the share sheet; if writing it or sharing it fails (not a cancel), it logs and
 * shares the text and link, so an image share is never worse than a text one. When there
 * is no share route at all, the text clipboard is the last resort.
 */
async function shareImage(
  payload: SharePayload,
  image: ShareImage,
  env: ShareEnv,
  isStillWanted: () => boolean,
): Promise<ShareResult> {
  const textOnly = withoutImage(payload);
  if (env.isNative()) {
    if (env.writeNativeImage && env.nativeShareFile) {
      try {
        const uri = await env.writeNativeImage(image);
        // The write is slow enough for the user to have moved on; don't open a sheet over what they're doing now
        if (!isStillWanted()) return "cancelled";
        await env.nativeShareFile(textOnly, uri);
        return "shared";
      } catch (error) {
        if (isSilentDismissal(error, true)) return "cancelled";
        console.error("[share] Sharing the image file failed, sharing the text instead", error);
      }
    }
    if (!isStillWanted()) return "cancelled";
    const result = await trySheet(env.nativeShare, textOnly, true);
    if (result) return result;
  } else {
    if (env.webShare && env.canShareImage?.(payload)) {
      try {
        await env.webShare(payload);
        return "shared";
      } catch (error) {
        if (isSilentDismissal(error, false)) return "cancelled";
        if (error instanceof Error && error.name === "NotAllowedError") return "needsTap";
        console.error("[share] Sharing the image failed", error);
        return "failed";
      }
    }
    if (env.downloadImage) {
      try {
        env.downloadImage(image);
        return "downloaded";
      } catch (error) {
        console.error("[share] Downloading the image failed", error);
      }
    }
  }
  return (await tryClipboard(textOnly, env)) ?? "failed";
}

/**
 * Runs the fallback chain against an environment.
 * @param payload - Title, text and/or URL to share, optionally with an image.
 * @param env - Injected capabilities.
 * @returns How it ended; never throws.
 */
export async function shareWith(payload: TextSharePayload, env: ShareEnv, options?: ShareOptions): Promise<TextShareResult>;
export async function shareWith(payload: SharePayload, env: ShareEnv, options?: ShareOptions): Promise<ShareResult>;
export async function shareWith(payload: SharePayload, env: ShareEnv, options: ShareOptions = {}): Promise<ShareResult> {
  if (payload.image) return shareImage(payload, payload.image, env, options.isStillWanted ?? (() => true));
  const text = withoutImage(payload);
  if (env.isNative()) {
    const result = await trySheet(env.nativeShare, text, true);
    if (result) return result;
  } else if (env.webShare) {
    const result = await trySheet(env.webShare, text, false);
    if (result) return result;
  }
  return (await tryClipboard(text, env)) ?? "failed";
}

async function nativeShare(payload: TextSharePayload): Promise<void> {
  // Imported lazily so the plugin stays out of the web bundle's critical path
  const { Share } = await import("@capacitor/share");
  await Share.share({ ...payload, dialogTitle: payload.title });
}

/**
 * Writes the PNG into the cache directory (no storage permission needed) and returns its
 * file URI. The caller's fixed file name means each share overwrites the last: the cache
 * holds at most one run card.
 */
async function writeNativeImage(image: ShareImage): Promise<string> {
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const { uri } = await Filesystem.writeFile({
    path: image.fileName,
    data: await blobToBase64(image.blob),
    directory: Directory.Cache,
  });
  return uri;
}

async function nativeShareFile(payload: TextSharePayload, fileUri: string): Promise<void> {
  const { Share } = await import("@capacitor/share");
  await Share.share({ ...payload, files: [fileUri], dialogTitle: payload.title });
}

/** Turns a payload into `navigator.share` data, attaching the image as a file when there is one. */
function toShareData({ title, text, url, image }: SharePayload): ShareData {
  const data: ShareData = { title, text, url };
  if (image) data.files = [new File([image.blob], image.fileName, { type: image.blob.type })];
  return data;
}

/** How long the object URL lives after the click, so the browser has started the download. */
const OBJECT_URL_REVOKE_MS = 10_000;

/** Saves an image via a temporary link; the object URL is revoked afterwards. */
function downloadImage(image: ShareImage): void {
  const href = URL.createObjectURL(image.blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = image.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), OBJECT_URL_REVOKE_MS);
}

/**
 * Shares through the best channel this device has. Call from a click handler (browsers
 * require a user gesture for the share sheet and the clipboard).
 * @param payload - Title, text and/or URL to share, optionally with an image.
 * @returns How it ended; never throws. Only image shares can end in "downloaded".
 * @example
 * const result = await share({ title: "Edy on Bike", url: buildInviteUrl("K7XM") });
 */
export function share(payload: TextSharePayload): Promise<TextShareResult>;
export function share(payload: SharePayload, options?: ShareOptions): Promise<ShareResult>;
export function share(payload: SharePayload, options?: ShareOptions): Promise<ShareResult> {
  const hasNavigator = typeof navigator !== "undefined";
  const canWebShare = hasNavigator && typeof navigator.share === "function";
  const canCopy = hasNavigator && !!navigator.clipboard;
  return shareWith(payload, {
    isNative,
    nativeShare,
    writeNativeImage,
    nativeShareFile,
    webShare: canWebShare ? (p) => navigator.share(toShareData(p)) : undefined,
    copyText: canCopy ? (t) => navigator.clipboard.writeText(t) : undefined,
    canShareImage:
      hasNavigator && typeof navigator.canShare === "function"
        ? (p) => navigator.canShare(toShareData(p))
        : undefined,
    downloadImage: typeof document !== "undefined" ? downloadImage : undefined,
  }, options);
}
