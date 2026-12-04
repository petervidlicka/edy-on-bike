import type { Metadata, Viewport } from "next";
import { Nunito, Space_Mono, Fredoka } from "next/font/google";
import "./globals.css";
import { AnalyticsInit } from "@/components/AnalyticsInit";
import { PLAY_ORIGIN } from "@/lib/inviteLink";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
});

const spaceMono = Space_Mono({
  variable: "--font-space-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
});

const fredoka = Fredoka({
  variable: "--font-fredoka",
  subsets: ["latin"],
  weight: "600",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(PLAY_ORIGIN),
  title: "Edy on Bike",
  description: "Jump, grind & chain BMX tricks across 4 worlds — solo or head-to-head multiplayer.",
  openGraph: {
    title: "Edy on Bike",
    description: "Jump, grind & chain BMX tricks across 4 worlds — solo or head-to-head multiplayer.",
    url: "/",
    siteName: "Edy on Bike",
    type: "website",
    // Rendered by `npm run store:graphics` from scripts/store/banner.html.
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Edy pulling a wheelie on a red BMX next to the Edy on Bike title" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Edy on Bike",
    description: "Jump, grind & chain BMX tricks across 4 worlds — solo or head-to-head multiplayer.",
    images: ["/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Edy on Bike",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${nunito.variable} ${spaceMono.variable} ${fredoka.variable} antialiased bg-zinc-900 text-zinc-100`}>
        <AnalyticsInit />
        {children}
      </body>
    </html>
  );
}
