<script lang="ts">
  // The Spotify page in Free mode (no Premium): what the Spotify app is
  // playing, with its controls. Songs are picked in the Spotify app itself.
  import { invoke } from "@tauri-apps/api/core";
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import { app, formatTime } from "$lib/state.svelte";
  import { spotify, pickImage, artistNames } from "$lib/spotify.svelte";

  const pb = $derived(spotify.playback);
  const t = $derived(pb?.item);
  let opening = $state(false);

  async function openApp() {
    opening = true;
    await invoke("set_spotify_app_hidden", { hidden: false }).catch(() => {});
    await invoke("start_spotify_app").catch((e) => (spotify.error = String(e)));
    setTimeout(() => {
      opening = false;
      spotify.refreshNow();
    }, 2500);
  }
</script>

<div class="page">
  <div class="top">
    <div>
      <span class="kicker">Spotify · Free mode</span>
      <h1>Playing in the Spotify app</h1>
    </div>
    <button class="pill primary" disabled={opening} onclick={openApp}><Icon name="external" size={14} />Open Spotify app</button>
  </div>

  {#if t}
    <div class="now glass-pane">
      <Cover url={pickImage(t.album.images, 300)} size={180} radius={12} />
      <div class="info">
        <h2 class="ellipsis">{t.name}</h2>
        <p class="muted ellipsis">{artistNames(t)}{t.album.name ? ` · ${t.album.name}` : ""}</p>
        <p class="muted time">{formatTime(spotify.position)} / {formatTime((t.duration_ms ?? 0) / 1000)}</p>
        <div class="buttons">
          <button class="icon-btn" aria-label="Previous" onclick={() => spotify.previous()}><Icon name="previous" size={22} /></button>
          <button class="play" aria-label={pb?.is_playing ? "Pause" : "Play"} onclick={() => spotify.toggle()}><Icon name={pb?.is_playing ? "pause" : "play"} size={22} /></button>
          <button class="icon-btn" aria-label="Next" onclick={() => spotify.next()}><Icon name="next" size={22} /></button>
        </div>
      </div>
    </div>
  {:else}
    <div class="now empty glass-pane">
      <Icon name="cloud" size={32} />
      <div>
        <h2>Nothing playing in Spotify</h2>
        <p class="muted">Open the Spotify app and play a song. It shows up here, in the player bar and in the Mini-Player, and you can pause and skip from Petal.</p>
      </div>
    </div>
  {/if}

  {#if spotify.error}<p class="error">{spotify.error}</p>{/if}

  <div class="about glass-pane">
    <h3>About Free mode</h3>
    <ul class="muted">
      <li>Pick songs, playlists and albums in the Spotify app. Spotify only lets other apps choose what plays for Premium accounts.</li>
      <li>Petal can play, pause and skip. Liking songs, the volume and (if Spotify doesn't allow it) jumping within a song are done in the Spotify app.</li>
      <li>Your Spotify listening still counts in Petal's Stats and Discord status.</li>
    </ul>
    <button class="link" onclick={() => app.go({ kind: "settings" })}>Have Premium? Switch to Premium in Settings → Spotify</button>
  </div>
</div>

<style>
  .page {
    padding: 24px 28px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 900px;
  }
  .top {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
  }
  .kicker {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  h1 {
    margin: 4px 0 0;
    font-size: 30px;
  }
  .now {
    display: flex;
    align-items: center;
    gap: 24px;
    padding: 20px;
    border-radius: calc(14px * var(--r, 1));
    background: var(--panel);
  }
  .now.empty {
    align-items: flex-start;
    gap: 16px;
    color: var(--muted);
  }
  .now.empty h2 {
    margin: 0 0 6px;
    color: var(--text);
    font-size: 18px;
  }
  .info {
    min-width: 0;
    flex: 1;
  }
  .info h2 {
    margin: 0 0 6px;
    font-size: 24px;
  }
  .info p {
    margin: 0 0 4px;
  }
  .time {
    font-variant-numeric: tabular-nums;
    font-size: 13px;
  }
  .buttons {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 14px;
  }
  .play {
    width: 52px;
    height: 52px;
    border-radius: calc(26px * var(--r, 1));
    border: 0;
    background: var(--accent);
    color: var(--on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .icon-btn {
    width: 40px;
    height: 40px;
  }
  .about {
    padding: 16px 20px;
    border-radius: calc(14px * var(--r, 1));
    background: var(--panel);
  }
  .about h3 {
    margin: 0 0 8px;
    font-size: 15px;
  }
  .about ul {
    margin: 0 0 10px;
    padding-left: 18px;
    line-height: 1.6;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    text-decoration: underline;
  }
</style>
