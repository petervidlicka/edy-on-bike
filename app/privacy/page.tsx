/**
 * Plain-language privacy policy at /privacy. Static server component: it reads no
 * storage and makes no requests, so it renders the same for every visitor. It scrolls
 * inside its own container because the game's global CSS locks html/body to the viewport.
 */
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { ScreenTitle } from "@/components/ui/ScreenTitle";
import { glassButtonStyle } from "@/components/ui/GlassButton";
import { text } from "@/components/ui/tokens";

/** Date shown at the top of the policy; update it whenever the text changes. */
const LAST_UPDATED = "2 December 2026";

/** Contact line shown in the policy. Replace before release. */
const CONTACT = "Contact details to be confirmed before release.";

/** Same suburban sky as the error screen, so the page matches the rest of the UI. */
const SKY_GRADIENT = "linear-gradient(#b8c6d4, #d4dce4)";

/** Scroll container: fills the viewport and scrolls itself, respecting the notch and home bar. */
const scrollerStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  height: "100dvh",
  overflowY: "auto",
  overscrollBehavior: "contain",
  WebkitOverflowScrolling: "touch",
  background: SKY_GRADIENT,
  boxSizing: "border-box",
  padding: [
    "calc(16px + env(safe-area-inset-top, 0px))",
    "calc(16px + env(safe-area-inset-right, 0px))",
    "calc(24px + env(safe-area-inset-bottom, 0px))",
    "calc(16px + env(safe-area-inset-left, 0px))",
  ].join(" "),
};

/** The policy is long: let the panel grow with its content instead of scrolling inside itself. */
const panelStyle: CSSProperties = {
  alignItems: "stretch",
  maxHeight: "none",
  overflowY: "visible",
  width: "100%",
  boxSizing: "border-box",
  textAlign: "left",
};

/** Page metadata for the browser tab and search results. */
export const metadata: Metadata = {
  title: "Privacy – Edy on Bike",
  description: "What Edy on Bike stores, where it is stored, and how to ask for a leaderboard entry to be removed.",
};

/**
 * The privacy policy page. Next.js requires route pages to be default exports.
 *
 * @returns The policy inside the game's glass panel, with a link back to the game.
 */
export default function PrivacyPage() {
  return (
    <div style={scrollerStyle}>
      <main style={{ maxWidth: 640, margin: "0 auto" }}>
        <GlassPanel style={panelStyle}>
          <ScreenTitle as="h1">Privacy</ScreenTitle>
          <p style={text.label}>Last updated: {LAST_UPDATED}</p>

          <p style={text.body}>
            Edy on Bike is a free game with no ads, no analytics, no tracking, no in-app purchases and no
            accounts. We don&apos;t use advertising or tracking tools. Here is what is stored, and where.
          </p>

          <ScreenTitle level="section" as="h2">On your device</ScreenTitle>
          <p style={text.body}>
            The game saves these in your browser&apos;s or app&apos;s local storage: your nickname, your chosen
            bike, your best score, unlock and mission progress, your music, sound effect, vibration and control
            settings, and which tips you have already seen. This stays on your device. Clearing your browser&apos;s
            site data or uninstalling the app deletes it.
          </p>

          <ScreenTitle level="section" as="h2">The leaderboard (optional)</ScreenTitle>
          <p style={text.body}>
            If you choose to save a score, the nickname you type, your score and the bike you rode are stored on
            our server and shown publicly to other players. Each nickname keeps its best score. Scores are not
            stored with IP addresses.
          </p>
          <p style={text.body}>
            To prevent abuse, the server briefly uses each request&apos;s IP address to limit how often it can be
            called. These counters expire after about a minute and are not linked to scores or nicknames.
          </p>

          <ScreenTitle level="section" as="h2">Multiplayer</ScreenTitle>
          <p style={text.body}>
            In a multiplayer room, your nickname, bike, rider position and score are sent to the game server and
            shown to the other players in that room. Rooms are temporary. The server keeps room state only in
            memory while players are connected, and nothing from a room is saved after it closes.
          </p>

          <ScreenTitle level="section" as="h2">Hosting providers</ScreenTitle>
          <p style={text.body}>
            Our hosting providers deliver the game and run the leaderboard database and multiplayer server. To do
            this they process requests like any web service and may keep standard, short-lived server logs.
          </p>

          <ScreenTitle level="section" as="h2">Children</ScreenTitle>
          <p style={text.body}>
            The game does not ask for real names, email addresses, photos or location. Nicknames are public, so
            please don&apos;t use a real name.
          </p>

          <ScreenTitle level="section" as="h2">Removing a leaderboard entry</ScreenTitle>
          <p style={text.body}>To ask for a leaderboard entry to be removed, use the contact line below.</p>
          <p style={text.body}>{CONTACT}</p>

          <Link href="/" style={{ ...glassButtonStyle("secondary"), alignSelf: "center", marginTop: 8 }}>
            Back to the game
          </Link>
        </GlassPanel>
      </main>
    </div>
  );
}
