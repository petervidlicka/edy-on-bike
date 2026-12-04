/**
 * Plain-language privacy policy at /privacy, kept in the game so it opens inside the native
 * apps. The public copy that the store listings link to is on the website
 * (https://edyonbike.com/privacy, edy-on-bike-web repo); keep the two in step. Static server component: it reads no
 * storage and makes no requests of its own, so it renders the same for every visitor. It scrolls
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
const LAST_UPDATED = "4 December 2026";

/** Who runs the game, as named in the policy. */
const OPERATOR = "Peter Vidlička";

/** Public contact for data questions and leaderboard removal requests. */
const CONTACT_EMAIL = "hello@edyonbike.com";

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
            Edy on Bike is a free game with no ads, no in-app purchases and no accounts. We don&apos;t use
            advertising tools or track you across other apps and websites. We do count, anonymously, how many
            people play (see Usage statistics below). Here is what is stored, and where.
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

          <ScreenTitle level="section" as="h2">Usage statistics</ScreenTitle>
          <p style={text.body}>
            To see how many people play, the game sends anonymous gameplay events to PostHog, an analytics
            service, on servers in the EU: when a page opens, when a run starts and ends (score, bike, how far you
            got, crashes), which bike you pick, and when you join or start a multiplayer race. Each event also
            says whether you play in a browser, on iOS or on Android, and PostHog derives a rough location
            (country) from the connection.
          </p>
          <p style={text.body}>
            These events don&apos;t include your nickname. The game sets no cookies and stores no analytics ID on
            your device, so we can&apos;t recognise you between visits or link the events to you.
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
          <p style={text.body}>
            To have a leaderboard entry removed, or to ask anything else about your data, write to the address
            below with the nickname it is saved under.
          </p>

          <ScreenTitle level="section" as="h2">Who runs the game</ScreenTitle>
          <p style={text.body}>
            Edy on Bike is made and run by {OPERATOR}, Czech Republic. Contact:{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: "inherit", fontWeight: 800 }}>
              {CONTACT_EMAIL}
            </a>
          </p>

          <Link href="/" style={{ ...glassButtonStyle("secondary"), alignSelf: "center", marginTop: 8 }}>
            Back to the game
          </Link>
        </GlassPanel>
      </main>
    </div>
  );
}
