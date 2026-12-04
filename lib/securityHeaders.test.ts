import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, buildSecurityHeaders } from "./securityHeaders";

/** The sources of one CSP directive, e.g. directive(csp, "connect-src"). */
function directive(csp: string, name: string): string[] {
  const entry = csp.split("; ").find((d) => d.startsWith(`${name} `));
  return entry ? entry.split(" ").slice(1) : [];
}

describe("buildContentSecurityPolicy", () => {
  it("lets production reach PostHog and the multiplayer Worker over wss", () => {
    const csp = buildContentSecurityPolicy({ isDev: false, multiplayerHost: "mp.example.workers.dev" });
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://*.posthog.com", "wss://mp.example.workers.dev"]);
    expect(directive(csp, "script-src")).not.toContain("'unsafe-eval'");
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "object-src")).toEqual(["'none'"]);
  });

  it("allows no socket at all when the build has no multiplayer host", () => {
    const csp = buildContentSecurityPolicy({ isDev: false });
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://*.posthog.com"]);
  });

  it("allows eval, hot reload and the local Worker over ws in development", () => {
    const csp = buildContentSecurityPolicy({ isDev: true });
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(directive(csp, "connect-src")).toEqual(
      expect.arrayContaining(["ws://localhost:8787", "ws://localhost:*"]),
    );
  });

  it("uses ws for a Worker on the local network", () => {
    const csp = buildContentSecurityPolicy({ isDev: true, multiplayerHost: "192.168.0.5:8787" });
    expect(directive(csp, "connect-src")).toContain("ws://192.168.0.5:8787");
  });

  it("adds a custom PostHog host by origin", () => {
    const csp = buildContentSecurityPolicy({ isDev: false, posthogHost: "https://ph.example.com/ingest" });
    expect(directive(csp, "connect-src")).toContain("https://ph.example.com");
    expect(directive(csp, "script-src")).toContain("https://ph.example.com");
  });
});

describe("buildSecurityHeaders", () => {
  it("sends the CSP alongside the framing, sniffing, referrer and permissions headers", () => {
    const keys = buildSecurityHeaders({ isDev: false }).map((h) => h.key);
    expect(keys).toEqual([
      "Content-Security-Policy",
      "X-Frame-Options",
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Permissions-Policy",
    ]);
  });
});
