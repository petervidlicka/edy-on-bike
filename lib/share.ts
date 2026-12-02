/**
 * Sharing with a fallback chain: the native share sheet in the Capacitor app, the Web
 * Share API in browsers that have it, and a clipboard copy of the link otherwise. The
 * decision logic takes its environment as an argument so it can be tested without a
 * DOM; `share()` wires in the real one. The plugin is imported lazily like haptics.
 */
import { isNative } from "./platform";

/** What to share. At least one field should be set. */
export interface SharePayload {
  title?: string;
  text?: string;
  url?: string;
}

/**
 * What happened, so the UI can say so: "shared" (a share sheet completed), "copied"
 * (fell back to the clipboard), "cancelled" (the user dismissed the sheet; not an error),
 * "failed" (nothing worked).
 */
export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/** The environment `shareWith` depends on; injected so tests can fake each branch. */
export interface ShareEnv {
  isNative: () => boolean;
  /** Opens the native sheet via the Capacitor plugin. */
  nativeShare: (payload: SharePayload) => Promise<void>;
  /** Web Share API, or undefined where the browser lacks it. */
  webShare?: (payload: SharePayload) => Promise<void>;
  /** Clipboard write, or undefined where unavailable (insecure contexts). */
  copyText?: (text: string) => Promise<void>;
}

/** The Web Share API and the share plugin both signal a dismissed sheet this way. */
function isCancel(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || /cancel/i.test(error.message));
}

/** What to put on the clipboard when sharing isn't available: the link, else the text. */
function clipboardText(payload: SharePayload): string | null {
  return payload.url ?? payload.text ?? null;
}

/**
 * Runs the fallback chain against an environment.
 * @param payload - Title, text and/or URL to share.
 * @param env - Injected capabilities.
 * @returns How it ended; never throws.
 */
export async function shareWith(payload: SharePayload, env: ShareEnv): Promise<ShareResult> {
  const sheet = env.isNative() ? env.nativeShare : env.webShare;
  if (sheet) {
    try {
      await sheet(payload);
      return "shared";
    } catch (error) {
      if (isCancel(error)) return "cancelled";
      console.warn("[share] Share sheet failed, trying the clipboard", error);
    }
  }
  const text = clipboardText(payload);
  if (text !== null && env.copyText) {
    try {
      await env.copyText(text);
      return "copied";
    } catch (error) {
      console.warn("[share] Copying to the clipboard failed", error);
    }
  }
  return "failed";
}

async function nativeShare(payload: SharePayload): Promise<void> {
  // Imported lazily so the plugin stays out of the web bundle's critical path
  const { Share } = await import("@capacitor/share");
  await Share.share({ ...payload, dialogTitle: payload.title });
}

/**
 * Shares through the best channel this device has. Call from a click handler (browsers
 * require a user gesture for the share sheet and the clipboard).
 * @param payload - Title, text and/or URL to share.
 * @returns How it ended; never throws.
 * @example
 * const result = await share({ title: "Edy on Bike", url: buildInviteUrl("K7XM") });
 */
export function share(payload: SharePayload): Promise<ShareResult> {
  const canWebShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const canCopy = typeof navigator !== "undefined" && !!navigator.clipboard;
  return shareWith(payload, {
    isNative,
    nativeShare,
    webShare: canWebShare ? (p) => navigator.share(p) : undefined,
    copyText: canCopy ? (t) => navigator.clipboard.writeText(t) : undefined,
  });
}
