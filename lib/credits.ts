/**
 * Third-party credit data for the in-app About / Credits screen. The wording follows
 * `docs/music-credits.md` and `public/voice/CREDITS.md`; change those first, then this file.
 */

/** A track licensed from Uppbeat, which asks for a specific credit format and licence code. */
export interface UppbeatTrack {
  title: string;
  artist: string;
  /** The artist's Uppbeat page, shown as a link. */
  artistUrl: string;
  licenseCode: string;
}

/** The two Uppbeat tracks (Suburban and Dubai biomes). */
export const UPPBEAT_TRACKS: readonly UppbeatTrack[] = [
  {
    title: "Isle Of Tiles",
    artist: "Ian Aisling",
    artistUrl: "https://uppbeat.io/c/ian-aisling",
    licenseCode: "ZAAGHJZDWAT0CGGY",
  },
  {
    title: "Tank Tank",
    artist: "Ian Aisling",
    artistUrl: "https://uppbeat.io/c/ian-aisling",
    licenseCode: "JZBHZCDYTQA9BNYP",
  },
];

/** Credit for the generated Austria and Tokyo tracks. */
export const GENERATED_MUSIC_CREDIT = "Austria and Tokyo music generated with ElevenLabs.";

/** Credit for the voice clips; every clip in `public/voice` is generated. */
export const VOICE_CREDIT = "Edy's voice generated with ElevenLabs.";

/** In-app route of the privacy policy. */
export const PRIVACY_PATH = "/privacy";

/**
 * Uppbeat's required first credit line for a track.
 * @param track - The track to credit.
 * @returns For example `Music: 'Tank Tank' by Ian Aisling on #Uppbeat`.
 */
export function formatUppbeatCreditLine(track: UppbeatTrack): string {
  return `Music: '${track.title}' by ${track.artist} on #Uppbeat`;
}
