"use client";

/** Starts product analytics once the page is running in the browser. */
import { useEffect } from "react";
import { initAnalytics } from "@/lib/analytics";

/**
 * Renders nothing; mounted once in the root layout so both routes (and the native app,
 * which loads the same pages) start PostHog before any game event is sent.
 * @example <body><AnalyticsInit />{children}</body>
 */
export function AnalyticsInit() {
  useEffect(() => initAnalytics(), []);
  return null;
}
