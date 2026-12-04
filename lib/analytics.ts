/**
 * Product analytics (PostHog): how many people play, how often, and on which platform.
 * The rest of the app only calls `track` with one of the typed events below, so the event
 * names and their properties live in one place and PostHog stays swappable.
 *
 * Runs cookieless: PostHog keeps its anonymous id in memory only, so nothing is written to
 * cookies or localStorage and no consent banner is needed. The trade-off is that every page
 * load (or app launch) counts as a new visitor. Builds without NEXT_PUBLIC_POSTHOG_KEY
 * (local dev, forks, tests) send nothing.
 */
import posthog from "posthog-js";
import { Capacitor } from "@capacitor/core";
import type { SkinId } from "@/game/types";
import type { JoinIntent } from "@/game/multiplayer/protocol";

/** PostHog project key; Next inlines it at build time, so web and native builds each bake in their own. */
const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;

/** Ingestion host. Defaults to PostHog's EU cloud; set it for a US project or a reverse proxy. */
const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";

/**
 * Every event the game sends, with its properties.
 * - `game_started`: a single-player run began (a revive does not start a new one).
 * - `game_over`: a single-player run ended; `new_best` matches the game-over screen's line.
 * - `bike_selected`: the player picked a bike or skin on the start screen.
 * - `multiplayer_joined`: the server accepted the player into a room; `mode` is how they got there.
 * - `multiplayer_race_started`: a multiplayer race's countdown finished and the race began, with the riders in it.
 */
export type AnalyticsEvent =
  | { name: "game_started"; props: { ranked: boolean; skin_id: SkinId } }
  | {
      name: "game_over";
      props: {
        score: number;
        ranked: boolean;
        new_best: boolean;
        skin_id: SkinId;
        biomes_reached: number;
        crashes: number;
        revives: number;
      };
    }
  | { name: "bike_selected"; props: { skin_id: SkinId } }
  | { name: "multiplayer_joined"; props: { mode: JoinIntent } }
  | { name: "multiplayer_race_started"; props: { players: number } };

let enabled = false;

/**
 * Starts PostHog once per page. Safe to call repeatedly and during server rendering
 * (it does nothing there), and a no-op when the build has no PostHog key.
 * @example useEffect(() => initAnalytics(), []);
 */
export function initAnalytics(): void {
  if (enabled || !POSTHOG_KEY || typeof window === "undefined") return;
  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    // Cookieless: see the module comment
    persistence: "memory",
    // Counts visits to / and /multiplayer, including client-side navigation between them
    capture_pageview: "history_change",
    capture_pageleave: false,
    // Canvas taps and HUD buttons would flood the project; only the typed events matter
    autocapture: false,
    disable_session_recording: true,
    disable_surveys: true,
    // No feature flags are used, so skip the flags request on every page load
    advanced_disable_flags: true,
    person_profiles: "identified_only",
  });
  // "web", "ios" or "android" on every event, to split players by where they play
  posthog.register({ platform: Capacitor.getPlatform() });
  enabled = true;
}

/**
 * Sends one game event. Does nothing until `initAnalytics` has run with a key, so callers
 * never need to check whether analytics is on.
 * @param event - Event name and its typed properties.
 * @example track({ name: "bike_selected", props: { skin_id: "classic" } });
 */
export function track(event: AnalyticsEvent): void {
  if (!enabled) return;
  posthog.capture(event.name, event.props);
}
