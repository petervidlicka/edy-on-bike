export enum GameState {
  IDLE = "IDLE",
  RUNNING = "RUNNING",
  CRASHING = "CRASHING",
  AMBULANCE = "AMBULANCE",
  GAME_OVER = "GAME_OVER",
}

export enum AmbulancePhase {
  DRIVING_IN = "DRIVING_IN",
  STOPPED = "STOPPED",
  REVIVING = "REVIVING",
  DRIVING_OUT = "DRIVING_OUT",
}

export interface AmbulanceState {
  x: number;
  y: number;
  width: number;
  height: number;
  phase: AmbulancePhase;
  phaseTimer: number;
  targetX: number;
  sirenFlash: number;
  reviveFlashOpacity: number;
}

export enum ObstacleType {
  ROCK = "ROCK",
  SMALL_TREE = "SMALL_TREE",
  TALL_TREE = "TALL_TREE",
  GIANT_TREE = "GIANT_TREE",
  SHOPPING_TROLLEY = "SHOPPING_TROLLEY",
  CAR = "CAR",
  SUV = "SUV",
  DELIVERY_VAN = "DELIVERY_VAN",
  PERSON_ON_BIKE = "PERSON_ON_BIKE",
  BUS_STOP = "BUS_STOP",
  SHIPPING_CONTAINER = "SHIPPING_CONTAINER",
  STRAIGHT_RAMP = "STRAIGHT_RAMP",
  CURVED_RAMP = "CURVED_RAMP",
  CONTAINER_WITH_RAMP = "CONTAINER_WITH_RAMP",

  // Dubai biome obstacles
  CAMEL = "CAMEL",
  SAND_TRAP = "SAND_TRAP",
  LAND_CRUISER = "LAND_CRUISER",
  PINK_G_CLASS = "PINK_G_CLASS",
  CACTUS = "CACTUS",
  DUBAI_CHOCOLATE = "DUBAI_CHOCOLATE",
  LAMBORGHINI_HURACAN = "LAMBORGHINI_HURACAN",
  FERRARI_458 = "FERRARI_458",
  CONVERTIBLE = "CONVERTIBLE",
  ROLLS_ROYCE_PHANTOM = "ROLLS_ROYCE_PHANTOM",
  PORSCHE_911 = "PORSCHE_911",
  DUBAI_BILLBOARD = "DUBAI_BILLBOARD",

  // Austria biome obstacles
  SNOWMAN = "SNOWMAN",
  FROZEN_LAKE = "FROZEN_LAKE",
  RED_DEER = "RED_DEER",
  BEER_CRATES = "BEER_CRATES",
  BEER_CRATE_WALL = "BEER_CRATE_WALL",
  SNOW_CAT = "SNOW_CAT",
  SNOW_KICKER = "SNOW_KICKER",
  FREERIDE_SKIER = "FREERIDE_SKIER",
  RACE_SKIER = "RACE_SKIER",
  SNOWBOARDER = "SNOWBOARDER",
  SNOW_SCOOTER = "SNOW_SCOOTER",

  // Tokyo biome obstacles
  KEI_CAR = "KEI_CAR",
  KEI_TRUCK = "KEI_TRUCK",
  JAPAN_TAXI = "JAPAN_TAXI",
  SAMURAI = "SAMURAI",
  SUSHI_ROLLS = "SUSHI_ROLLS",
  VENDING_MACHINE = "VENDING_MACHINE",
  SAKE_BARRELS = "SAKE_BARRELS",
  DELIVERY_SCOOTER = "DELIVERY_SCOOTER",
  UMBRELLA_CYCLIST = "UMBRELLA_CYCLIST",
  KAWAII_BARRIER = "KAWAII_BARRIER",
  MANEKI_NEKO = "MANEKI_NEKO",
  RAMEN_BOWL = "RAMEN_BOWL",
  SHIBA_INU = "SHIBA_INU",
}

export enum TrickType {
  NONE = "NONE",
  SUPERMAN = "SUPERMAN",
  NO_HANDER = "NO_HANDER",
}

/** Profile of a ramp the rider is on or just left: a straight wedge or a curved kicker. */
export type RampType = "straight" | "curved";

/** Rotation direction of a flip: 1 = backflip (CCW), -1 = frontflip (CW). */
export type FlipDirection = 1 | -1;

export interface PlayerState {
  x: number;
  y: number;
  width: number;
  height: number;
  velocityY: number;
  jumpCount: number;
  isOnGround: boolean;
  wheelRotation: number;
  /** Bike tilt in radians — positive = front wheel up (lean back). */
  bikeTilt: number;
  /** Rider backward lean in radians. 0 = default, positive = lean back. */
  riderLean: number;
  /** 0 = seated on saddle, 1 = standing/raised off seat. */
  riderCrouch: number;
  /** 0 = legs extended to pedals, 1 = knees pulled toward chest. */
  legTuck: number;
  /** When riding on top of a rideable obstacle, this is the obstacle reference. null otherwise. */
  ridingObstacle: ObstacleInstance | null;
  /** Flip rotation angle in radians. 0 = not flipping, 2*PI = complete. */
  backflipAngle: number;
  /** Whether a flip trick is in progress. */
  isBackflipping: boolean;
  /**
   * Rotation direction, always a `FlipDirection` (1 = backflip, -1 = frontflip). Typed
   * `number` only because multiplayer ghost snapshots carry it as a plain number
   * (`GhostSnapshot.fd`); narrow it together with the protocol.
   */
  flipDirection: number;
  /** How many flips the player intends to complete. Starts at 1, incremented by additional input. */
  targetFlipCount: number;
  /** Current active pose trick (mutually exclusive with flips). */
  activeTrick: TrickType;
  /** Progress of pose trick animation: 0 = neutral, 1 = fully extended. Animates 0→1→0. */
  trickProgress: number;
  /** Phase of pose trick: 'extend' (0→1) or 'return' (1→0). */
  trickPhase: "extend" | "return";
  /** Number of completed pose trick cycles in current airtime. */
  trickCompletions: number;
  /** How many pose trick cycles the player intends to complete. Starts at 1, incremented by additional input. */
  targetTrickCount: number;
  /** Pending ramp boost type. 'straight' = more distance, 'curved' = more height. */
  rampBoost: RampType | null;
  /** Current ramp surface angle in radians for bike tilt matching. */
  rampSurfaceAngle: number;
}

export interface ObstacleInstance {
  type: ObstacleType;
  x: number;
  y: number;
  width: number;
  height: number;
  rideable: boolean;
  /** True for ramp obstacles — player rides over them, never crashes. */
  ramp: boolean;
  /** Set for obstacles that travel on their own (skiers, snow scooters); absent for static ones. */
  motion?: ObstacleMotion;
}

/**
 * Self-propulsion of a moving obstacle. Its shift from a static obstacle's position is a
 * function of distance to the rider, bounded by `offset`; spawn gaps are padded by that
 * bound, so moving obstacles never bunch up into an unjumpable pair.
 */
export interface ObstacleMotion {
  /** Shift by the time it reaches the rider (px): positive moves with the rider (arrives late), negative comes towards it (arrives early). */
  offset: number;
  /** Where the obstacle would be if it were static; scrolls with the world. */
  staticX: number;
}

export interface BackgroundLayer {
  elements: BackgroundElement[];
  speedRatio: number;
  offset: number;
}

// --- Skin types ---

export type SkinId = "default" | "racer" | "cowboy" | "royal" | "neon" | "stealth" | "sunset" | "glacier";

export type HelmetStyle = "standard" | "aero" | "cowboy" | "crown" | "cap" | "goggles";

export type BikeStyle = "bmx" | "racing" | "mtb" | "cruiser" | "fixie" | "fatTire";

export interface SkinColors {
  wheel: string;
  frame: string;
  helmet: string;
  skin: string;
  shirt: string;
  pants: string;
}

export interface SkinDefinition {
  id: SkinId;
  name: string;
  helmetStyle: HelmetStyle;
  bikeStyle: BikeStyle;
  unlockScore: number;
  colors: SkinColors;
}

export interface SkinUnlockState {
  selectedSkinId: SkinId;
  bestScore: number;
  cheatUnlocked: boolean;
}

/**
 * One piece of a parallax layer. `T` is the biome's element-type union (e.g. "house" |
 * "deer"), which picks the drawer; layers that mix biomes use the default `string`.
 */
export interface BackgroundElement<T extends string = string> {
  /** Element type — picks the drawer in the biome's `backgroundDrawers` map. */
  type: T;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  roofColor?: string;
  variant?: number;
}
