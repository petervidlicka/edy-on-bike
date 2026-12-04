/**
 * HTTP security headers for every page and API response of the web build (next.config.ts).
 * The native apps are a static export served by Capacitor, which can't send headers.
 *
 * The Content-Security-Policy lists every place the game loads from or talks to: its own
 * origin, PostHog and the multiplayer Worker. Anything else (an injected script's beacon,
 * a framing site, a plugin object) is blocked. Scripts keep 'unsafe-inline' because Next
 * inlines its hydration data and a nonce would force every page to render dynamically.
 */

/** Build-time settings that change what the policy must allow. */
export interface SecurityHeaderOptions {
  /** `next dev`: React's dev tooling needs eval and the dev server's own socket. */
  isDev: boolean;
  /** NEXT_PUBLIC_MULTIPLAYER_HOST, e.g. "edy-on-bike-multiplayer.example.workers.dev". */
  multiplayerHost?: string;
  /** NEXT_PUBLIC_POSTHOG_HOST when set (a US project or a reverse proxy). */
  posthogHost?: string;
}

/** A header as next.config.ts `headers()` expects it. */
export interface SecurityHeader {
  key: string;
  value: string;
}

/** PostHog's cloud: ingestion (eu.i / us.i) and its lazily loaded config and extension scripts. */
const POSTHOG_CLOUD = "https://*.posthog.com";

/** Loopback and private-network hosts are `wrangler dev` without TLS (as in lib/multiplayerConfig.ts). */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * Socket origin the client opens for a multiplayer host, matching multiplayerConfig's choice
 * of ws:// for local hosts and wss:// otherwise.
 */
function socketSource(host: string): string {
  return `${LOCAL_HOST.test(host) ? "ws" : "wss"}://${host}`;
}

/**
 * The Content-Security-Policy value for one build.
 * @param options - What this build talks to.
 * @returns The policy, directives separated by "; ".
 * @example buildContentSecurityPolicy({ isDev: false, multiplayerHost: "mp.example.dev" })
 */
export function buildContentSecurityPolicy(options: SecurityHeaderOptions): string {
  const { isDev, multiplayerHost, posthogHost } = options;
  const posthog = [POSTHOG_CLOUD, ...(posthogHost ? [new URL(posthogHost).origin] : [])];
  // Development falls back to the local Worker on localhost:8787 (lib/multiplayerConfig.ts)
  const multiplayer = multiplayerHost ?? (isDev ? "localhost:8787" : undefined);

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : []), ...posthog],
    "style-src": ["'self'", "'unsafe-inline'"],
    // data: and blob: for the run card the share sheet renders from a canvas
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "media-src": ["'self'", "blob:"],
    "connect-src": [
      "'self'",
      ...posthog,
      ...(multiplayer ? [socketSource(multiplayer)] : []),
      // Hot reload socket of `next dev`
      ...(isDev ? ["ws://localhost:*", "ws://127.0.0.1:*"] : []),
    ],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/**
 * Every security header the web build sends.
 * @param options - What this build talks to (see buildContentSecurityPolicy).
 * @returns Headers for a next.config.ts `headers()` entry.
 */
export function buildSecurityHeaders(options: SecurityHeaderOptions): SecurityHeader[] {
  return [
    { key: "Content-Security-Policy", value: buildContentSecurityPolicy(options) },
    // Older browsers ignore frame-ancestors; this covers them
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // The game uses none of these; gamepad and fullscreen stay at their defaults
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  ];
}
