import type { SmartPlaylist } from "./smart";
import type { SongSort } from "./songSort";

// Shapes shared across the app. Names follow GLOSSARY.md.

/** A music file in the Music Folder (see "Local File" in GLOSSARY.md). */
export interface LocalFile {
  path: string;
  title: string;
  artist: string;
  album: string;
  trackNumber: number | null;
  durationSecs: number;
  format: string;
  modified: number;
  /** When the file arrived in the Music Folder (seconds since 1970); 0 if not known. */
  added?: number;
}

export type ThemeId = "midnight" | "light" | "oled" | "neon" | "custom";
export type FontId = "segoe" | "bahnschrift" | "verdana" | "trebuchet" | "georgia" | "consolas";
export type Roundness = "sharp" | "normal" | "round";
export type CardSize = "small" | "medium" | "large";
export type NowPlayingBackground = "cover" | "accent" | "plain";
export type StartPage = "last" | "home" | "spotify" | "files";
export type SidebarItemId = "home" | "spotify" | "files" | "stats" | "filePlaylists";
export type PlayerButtonId = "shuffle" | "repeat" | "like" | "source" | "devices" | "queue" | "nowPlaying" | "speed" | "volume";
export type SongColumnId = "number" | "cover" | "album" | "time";
export type HomeSectionId = "recent" | "albums" | "artists" | "liked" | "spRecent" | "spTopArtists" | "spPlaylists";
export type ShortcutAction = "playPause" | "next" | "previous" | "volumeUp" | "volumeDown";
export type RepeatMode = "off" | "all" | "one";

export interface HomeSection {
  id: HomeSectionId;
  visible: boolean;
}

export interface SidebarItem {
  id: SidebarItemId;
  visible: boolean;
}

/** The three colours of the Custom theme; the rest are mixed from them. */
export interface CustomColours {
  background: string;
  panel: string;
  text: string;
}

export interface Settings {
  theme: ThemeId;
  accent: string;
  musicFolder: string | null;
  compact: boolean;
  backgroundImage: string | null;
  startWithWindows: boolean;
  /** Rest automatically while a full-screen program is running. */
  autoRest: boolean;
  /** Games that also start Resting when they play in a window: program file names like "game.exe". */
  restGames: string[];
  homeSections: HomeSection[];
  shortcuts: Record<ShortcutAction, string>;
  /** The Client ID from the user's own Spotify developer app. Not a secret. */
  spotifyClientId: string;
  /** Premium: Petal picks and plays Spotify songs. Free: Petal follows and controls the Spotify app (no Premium needed). */
  spotifyPlan: "premium" | "free";
  /** Keep the official Spotify app's window hidden while Petal uses it. */
  hideSpotifyApp: boolean;

  // ---- Look ----
  customColours: CustomColours;
  font: FontId;
  /** Size of everything in the window: 0.8 to 1.25. */
  scale: number;
  roundness: Roundness;
  cardSize: CardSize;
  /** Blur, shadows and animations. Off is lighter on older PCs. */
  effects: boolean;
  /** Glass mode: see-through frosted panels over a soft colour wash. */
  glass: boolean;
  /** The colour the glass is tinted with. */
  glassColour: string;
  /** How frosted the glass is: blur in pixels, 0 (clear) to 40. */
  glassFrost: number;
  /** Background picture blur in pixels (0 to 40). */
  backgroundBlur: number;
  /** How much the background picture is darkened (or lightened): 0 to 0.9. */
  backgroundDim: number;

  // ---- Layout ----
  sidebarItems: SidebarItem[];
  /** Sidebar shows only icons. */
  sidebarCollapsed: boolean;
  /** Which side of the window the Sidebar is on. */
  sidebarSide: "left" | "right";
  /** Where the player bar sits. */
  playerBarAt: "bottom" | "top";
  playerButtons: Record<PlayerButtonId, boolean>;
  songColumns: Record<SongColumnId, boolean>;

  // ---- Playback ----
  /** Songs start with a double click instead of one click. */
  doubleClickToPlay: boolean;
  /** How much the volume shortcut keys change the volume: 0.02 to 0.2. */
  volumeStep: number;
  nowPlayingBackground: NowPlayingBackground;
  /** How the Now Playing screen is arranged. */
  nowPlayingLayout: NowPlayingLayout;
  showNextUp: boolean;
  /** Seconds one Local File fades into the next: 0 (off) to 12. */
  crossfadeSecs: number;
  /** Songs of an album that carry on into each other play with no gap between them. */
  gapless: boolean;
  /** Songs from My Files at least this many minutes long carry on where you stopped (0: never). */
  resumeLongerThan: number;
  /** How fast songs from My Files play: 0.5 to 2 (1 is normal). */
  speed: number;
  /** The Mini-Player: a slim bar, or a larger one with volume and the next song. */
  miniSize: "small" | "large";
  /** Show lyrics on Now Playing when the song has them. */
  showLyrics: boolean;
  /** Ask LRCLIB for lyrics of songs that have none (Find Lyrics Online). */
  lyricsOnline: boolean;
  /** The Equalizer (for Local Files). */
  eqOn: boolean;
  /** Which preset is picked, or "custom". */
  eqPreset: string;
  /** Each band's boost or cut in dB, -12 to 12. */
  eqGains: number[];
  /** Moving bars on Now Playing that follow the music (Local Files). */
  showVisualizer: boolean;

  // ---- Startup and window ----
  startPage: StartPage;
  showGreeting: boolean;
  /** Shown in the Home greeting, e.g. "Good evening, Sam". */
  greetingName: string;
  /** The window's close button hides Petal to the tray (else it quits). */
  closeToTray: boolean;
  /** Look for a new version when Petal opens and every few hours. */
  checkForUpdates: boolean;
  /** Download new versions quietly and install them when Petal isn't in use. */
  autoInstallUpdates: boolean;
  /** Look up covers for albums that have none, on MusicBrainz (sends album and artist names there). */
  findCoversOnline: boolean;
  /** Notice new, removed or changed songs in the Music Folder by itself. */
  watchFolder: boolean;
  /** Show what's playing on the user's Discord profile. */
  discordStatus: boolean;
  /** The Application ID of the user's own Discord app (its name is what Discord shows). Not a secret. */
  discordAppId: string;
}

/** A playlist of Local Files, saved only on this PC. */
export interface FilePlaylist {
  id: string;
  name: string;
  paths: string[];
}

export interface SavedData {
  likedFiles: string[];
  filePlaylists: FilePlaylist[];
  /** Playlists that fill themselves from rules. */
  smartPlaylists: SmartPlaylist[];
  /** Most recent first. */
  recentlyPlayed: string[];
  /** Groups the user said aren't duplicates (Find Duplicates), by their key. */
  notDuplicates: string[];
  /** Where the user stopped in long songs (path → seconds), to carry on from there. */
  resumeAt: Record<string, number>;
  /** How each song list is sorted (list → sort); lists not in here keep their own order. */
  listSorts: Record<string, SongSort>;
  /** Pictures chosen for playlists (playlist id → the saved copy); others show a collage of their covers. */
  playlistPictures: Record<string, string>;
}

/** Where the user left off, restored when Petal opens. */
export interface Session {
  view: View;
  /** Kept in its own file ("queue"); older versions saved it here. */
  queue: string[];
  queueIndex: number;
  /** The song that was on, so the right one is found even if the queue file is older. */
  queueSong?: string | null;
  /** Set while loading (never saved): the queue came from its own file, so it needn't be written again. */
  queueFromFile?: boolean;
  position: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

export type View =
  | { kind: "home" }
  | { kind: "spotify"; tab?: "playlists" | "liked" | "search" }
  | { kind: "spPlaylist"; id: string }
  | { kind: "spAlbum"; id: string }
  | { kind: "spArtist"; id: string }
  | { kind: "files"; list: "songs" | "artists" | "albums" | "liked" | "duplicates" }
  | { kind: "artist"; name: string }
  | { kind: "album"; name: string; artist: string }
  | { kind: "playlist"; id: string }
  | { kind: "smart"; id: string }
  | { kind: "settings" }
  | { kind: "queue" }
  | { kind: "stats" };

export const THEMES: { id: ThemeId; name: string }[] = [
  { id: "midnight", name: "Midnight" },
  { id: "light", name: "Light" },
  { id: "oled", name: "OLED Black" },
  { id: "neon", name: "Neon" },
  { id: "custom", name: "Custom" },
];

/** Fonts that come with Windows, so nothing has to be downloaded. */
export const FONTS: { id: FontId; name: string; css: string }[] = [
  { id: "segoe", name: "Segoe UI", css: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' },
  { id: "bahnschrift", name: "Bahnschrift", css: 'Bahnschrift, "Segoe UI", sans-serif' },
  { id: "verdana", name: "Verdana", css: 'Verdana, "Segoe UI", sans-serif' },
  { id: "trebuchet", name: "Trebuchet", css: '"Trebuchet MS", "Segoe UI", sans-serif' },
  { id: "georgia", name: "Georgia", css: 'Georgia, "Times New Roman", serif' },
  { id: "consolas", name: "Consolas", css: 'Consolas, "Cascadia Mono", monospace' },
];

export const ROUNDNESS: Record<Roundness, number> = { sharp: 0.25, normal: 1, round: 1.7 };
export const CARD_SIZES: Record<CardSize, number> = { small: 116, medium: 148, large: 188 };

export const SIDEBAR_NAMES: Record<SidebarItemId, string> = {
  home: "Home",
  spotify: "Spotify",
  files: "My Files",
  stats: "Stats",
  filePlaylists: "File Playlists",
};

/** "Carry on where I stopped" choices, in minutes (0: off). */
export const RESUME_AFTER = [0, 10, 20, 30, 60] as const;

/** The playback speeds to pick from. */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/** "1×", "1.25×" */
export function speedLabel(rate: number): string {
  return `${rate}×`;
}

export const PLAYER_BUTTON_NAMES: Record<PlayerButtonId, string> = {
  shuffle: "Shuffle",
  repeat: "Repeat",
  like: "Like (♥)",
  source: "Spotify / Local File label",
  devices: "Play on another device",
  queue: "Queue",
  nowPlaying: "Now Playing",
  speed: "Playback speed",
  volume: "Volume",
};

export const SONG_COLUMN_NAMES: Record<SongColumnId, string> = {
  number: "Number",
  cover: "Cover Art",
  album: "Album",
  time: "Length",
};

export const SECTION_NAMES: Record<HomeSectionId, string> = {
  recent: "Recently played",
  albums: "Your albums",
  artists: "Your artists",
  liked: "Liked Files",
  spRecent: "Recently played on Spotify",
  spTopArtists: "Your top artists",
  spPlaylists: "Your Spotify playlists",
};

export const SHORTCUT_NAMES: Record<ShortcutAction, string> = {
  playPause: "Play / pause",
  next: "Next song",
  previous: "Previous song",
  volumeUp: "Volume up",
  volumeDown: "Volume down",
};

export const DEFAULT_SETTINGS: Settings = {
  theme: "midnight",
  accent: "#7c5cff",
  musicFolder: null,
  compact: false,
  backgroundImage: null,
  startWithWindows: false,
  autoRest: true,
  restGames: [],
  homeSections: [
    { id: "spRecent", visible: true },
    { id: "spPlaylists", visible: true },
    { id: "spTopArtists", visible: true },
    { id: "recent", visible: true },
    { id: "albums", visible: true },
    { id: "artists", visible: true },
    { id: "liked", visible: true },
  ],
  shortcuts: {
    playPause: "Control+Alt+Space",
    next: "Control+Alt+ArrowRight",
    previous: "Control+Alt+ArrowLeft",
    volumeUp: "Control+Alt+ArrowUp",
    volumeDown: "Control+Alt+ArrowDown",
  },
  spotifyClientId: "",
  spotifyPlan: "premium",
  hideSpotifyApp: true,

  customColours: { background: "#14161f", panel: "#1c1f2b", text: "#f2f3f7" },
  font: "segoe",
  scale: 1,
  roundness: "normal",
  cardSize: "medium",
  effects: true,
  glass: false,
  glassColour: "#7fb2ff",
  glassFrost: 24,
  backgroundBlur: 0,
  backgroundDim: 0.55,

  sidebarItems: [
    { id: "home", visible: true },
    { id: "spotify", visible: true },
    { id: "files", visible: true },
    { id: "stats", visible: true },
    { id: "filePlaylists", visible: true },
  ],
  sidebarCollapsed: false,
  sidebarSide: "left",
  playerBarAt: "bottom",
  playerButtons: { shuffle: true, repeat: true, like: true, source: true, devices: true, queue: true, nowPlaying: true, speed: true, volume: true },
  songColumns: { number: true, cover: true, album: true, time: true },

  doubleClickToPlay: false,
  volumeStep: 0.05,
  nowPlayingBackground: "cover",
  nowPlayingLayout: "side",
  showNextUp: true,
  crossfadeSecs: 0,
  gapless: true,
  resumeLongerThan: 20,
  speed: 1,
  miniSize: "small",
  showLyrics: false,
  lyricsOnline: false,
  eqOn: false,
  eqPreset: "flat",
  eqGains: [0, 0, 0, 0, 0],
  showVisualizer: false,

  startPage: "last",
  showGreeting: true,
  greetingName: "",
  closeToTray: true,
  checkForUpdates: true,
  autoInstallUpdates: true,
  findCoversOnline: false,
  watchFolder: true,
  discordStatus: false,
  discordAppId: "",
};

/** Settings that make up "the look", for the "Reset look" button. */
/** Side by side: cover left, details right. Centred: cover above, details below. Big cover: the cover fills the screen with the controls over it. */
export type NowPlayingLayout = "side" | "centered" | "cover";

export const NOW_PLAYING_LAYOUTS: Record<NowPlayingLayout, string> = {
  side: "Side by side",
  centered: "Centred",
  cover: "Big cover",
};

export const LOOK_KEYS = [
  "theme",
  "accent",
  "compact",
  "customColours",
  "font",
  "scale",
  "roundness",
  "cardSize",
  "effects",
  "glass",
  "glassColour",
  "glassFrost",
  "backgroundBlur",
  "backgroundDim",
  "sidebarItems",
  "sidebarCollapsed",
  "sidebarSide",
  "playerBarAt",
  "playerButtons",
  "songColumns",
  "nowPlayingBackground",
  "nowPlayingLayout",
  "showNextUp",
  "showGreeting",
] as const satisfies readonly (keyof Settings)[];

export const DEFAULT_DATA: SavedData = { likedFiles: [], filePlaylists: [], smartPlaylists: [], recentlyPlayed: [], notDuplicates: [], resumeAt: {}, listSorts: {}, playlistPictures: {} };

export const DEFAULT_SESSION: Session = {
  view: { kind: "home" },
  queue: [],
  queueIndex: -1,
  position: 0,
  volume: 0.8,
  shuffle: false,
  repeat: "off",
};
