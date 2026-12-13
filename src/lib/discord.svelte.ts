// Discord Status: tells the Discord app on this PC what's playing, so the
// user's profile shows "Listening to …". Off unless turned on in Settings.
// Rust does the talking (see discord.rs); this only decides what to show.

import { invoke } from "@tauri-apps/api/core";
import { app } from "./state.svelte";
import { controls } from "./controls.svelte";

/** A Discord Application ID is a long number. */
export function validAppId(id: string) {
  return /^\d{15,25}$/.test(id.trim());
}

export function startDiscordStatus() {
  let lastKey = "";
  let lastStart = 0;
  $effect.root(() => {
    $effect(() => {
      const on = app.settings.discordStatus && validAppId(app.settings.discordAppId);
      const n = controls.now;
      const appId = on ? app.settings.discordAppId.trim() : "";
      // Paused or stopped: nothing is shown.
      const playing = on && n && n.playing ? n : null;
      // With a Playback Speed other than 1, a Local File's time on the clock differs from its length.
      const speed = playing?.source === "local" ? app.settings.playbackSpeed : 1;
      const startedAt = playing ? Math.round(Date.now() - (playing.position / speed) * 1000) : 0;
      const picture = playing ? (playing.bigCoverUrl ?? playing.coverUrl) : null;
      const song = playing
        ? {
            title: playing.title,
            artist: playing.artist,
            album: playing.album,
            startedAt,
            endsAt: playing.duration > 0 ? Math.round(startedAt + (playing.duration / speed) * 1000) : null,
            imageUrl: picture?.startsWith("https://") ? picture : null,
          }
        : null;
      // The song's place moves every second; Discord only needs telling
      // when something else changes, or after a jump (seeking).
      const key = JSON.stringify([appId, song && [song.title, song.artist, song.album, song.imageUrl, song.endsAt && Math.round(playing!.duration)]]);
      if (key === lastKey && (!song || Math.abs(startedAt - lastStart) < 3000)) return;
      lastKey = key;
      lastStart = startedAt;
      invoke("set_discord_status", { appId, song }).catch(() => {});
    });
  });
}
