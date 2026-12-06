import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.edyonbike.app",
  appName: "Edy on Bike",
  webDir: "out",
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1500,
      backgroundColor: "#18181b",
      showSpinner: false,
    },
    // Full-screen game: hides the status bar, and on iOS the home indicator. Android's
    // immersive swipe behaviour is set in MainActivity, which re-hides the bars on focus.
    SystemBars: {
      hidden: true,
    },
  },
};

export default config;
