// One set of controls for whatever is playing: a Local File (played by Petal)
// or a Spotify Song (played by the Spotify app). The player bar, Now Playing,
// Mini-Player, shortcut keys and tray all go through here.

import { app } from "./state.svelte";
import { player } from "./player.svelte";
import { spotify, pickImage, artistNames } from "./spotify.svelte";
import type { RepeatMode } from "./types";

export type Source = "local" | "spotify";

export interface NowPlaying {
  source: Source;
  title: string;
  artist: string;
  album: string;
  /** Local File path for Petal's cover:// pictures, or a web address for Spotify's. */
  coverPath: string | null;
  coverUrl: string | null;
  bigCoverUrl: string | null;
  duration: number;
  position: number;
  playing: boolean;
  liked: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  /** Where Spotify is playing, e.g. this PC or a phone. */
  deviceName: string | null;
  /** What can be changed. In Spotify Free mode, Spotify doesn't let Petal like songs or set the volume. */
  can: { like: boolean; volume: boolean; seek: boolean; shuffle: boolean; repeat: boolean };
}

const ALL = { like: true, volume: true, seek: true, shuffle: true, repeat: true };

class Controls {
  /** Which kind of music the controls act on: whichever started last. */
  source = $state<Source>("local");

  constructor() {
    player.onStartedPlaying = () => {
      if (this.source === "spotify" && spotify.isPlaying) spotify.pause();
      this.source = "local";
    };
    spotify.onStartedPlaying = () => {
      if (player.playing) player.pause();
      this.source = "spotify";
    };
  }

  now = $derived.by((): NowPlaying | null => {
    if (this.source === "spotify") {
      const pb = spotify.playback;
      const t = pb?.item;
      if (!pb || !t) return null;
      return {
        source: "spotify",
        title: t.name,
        artist: artistNames(t),
        album: t.album?.name ?? "",
        coverPath: null,
        coverUrl: pickImage(t.album?.images, 64),
        bigCoverUrl: pickImage(t.album?.images, 600),
        duration: t.duration_ms / 1000,
        position: spotify.position,
        playing: pb.is_playing,
        liked: !!spotify.likedState[t.uri],
        shuffle: pb.shuffle_state,
        repeat: pb.repeat_state === "context" ? "all" : pb.repeat_state === "track" ? "one" : "off",
        volume: (pb.device?.volume_percent ?? 100) / 100,
        deviceName: pb.device?.name ?? null,
        can: spotify.free
          ? { like: false, volume: false, seek: spotify.freeSeekable, shuffle: spotify.freeCanShuffle, repeat: spotify.freeCanRepeat }
          : ALL,
      };
    }
    const f = player.current;
    if (!f) return null;
    return {
      source: "local",
      title: f.title,
      artist: f.artist,
      album: f.album,
      coverPath: f.path,
      coverUrl: null,
      bigCoverUrl: null,
      duration: player.duration,
      position: player.position,
      playing: player.playing,
      liked: app.likedSet.has(f.path),
      shuffle: player.shuffle,
      repeat: player.repeat,
      volume: player.volume,
      deviceName: null,
      can: ALL,
    };
  });

  toggle() {
    if (this.source === "spotify") return spotify.toggle();
    player.toggle();
  }
  next() {
    if (this.source === "spotify") return spotify.next();
    player.next();
  }
  previous() {
    if (this.source === "spotify") return spotify.previous();
    player.previous();
  }
  seek(secs: number) {
    if (this.source === "spotify") return spotify.seek(secs);
    player.seek(secs);
  }
  setVolume(v: number) {
    if (this.source === "spotify") return spotify.setVolume(v);
    player.setVolume(v);
  }
  changeVolume(by: number) {
    this.setVolume((this.now?.volume ?? player.volume) + by);
  }
  toggleShuffle() {
    if (this.source === "spotify") return spotify.toggleShuffle();
    player.toggleShuffle();
  }
  cycleRepeat() {
    if (this.source === "spotify") return spotify.cycleRepeat();
    player.cycleRepeat();
  }
  toggleLike() {
    if (this.source === "spotify") {
      const t = spotify.playback?.item;
      if (t) spotify.toggleLike(t);
      return;
    }
    const f = player.current;
    if (f) app.toggleLike(f.path);
  }
  /** Opens the artist's page: the Spotify artist, or the artist in My Files. */
  openArtist() {
    if (this.source === "spotify") {
      const a = spotify.playback?.item?.artists[0];
      if (a?.id) app.go({ kind: "spArtist", id: a.id });
      return;
    }
    const f = player.current;
    if (f) app.go({ kind: "artist", name: f.artist });
  }
}

export const controls = new Controls();
