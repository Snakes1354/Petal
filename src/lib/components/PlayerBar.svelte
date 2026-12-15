<script lang="ts">
  import type { View } from "$lib/types";
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import DevicePicker from "./DevicePicker.svelte";
  import SpeedPicker from "./SpeedPicker.svelte";
  import { app, formatTime } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { spotify } from "$lib/spotify.svelte";
  import { controls } from "$lib/controls.svelte";

  const now = $derived(controls.now);
  const message = $derived(controls.source === "spotify" ? spotify.error : player.error);
  // Which buttons show, from Settings → Layout.
  const show = $derived(app.settings.playerButtons);

  // The Queue button opens the Queue page, and closes it again back to where you were.
  let beforeQueue: View = { kind: "home" };
  function toggleQueue() {
    if (app.view.kind === "queue") app.go(beforeQueue);
    else {
      beforeQueue = $state.snapshot(app.view) as View;
      app.go({ kind: "queue" });
    }
  }
</script>

<footer class="glass-pane">
  <div class="now">
    {#if now}
      <button class="cover-btn" aria-label="Open Now Playing" title="Now Playing" onclick={() => (app.nowPlayingOpen = true)}>
        <Cover path={now.coverPath} url={now.coverUrl} size={54} radius={8} />
      </button>
      <div class="text">
        <span class="title ellipsis">{now.title}</span>
        <button class="artist ellipsis" onclick={() => controls.openArtist()}>{now.artist}</button>
      </div>
      {#if show.like && now.can.like}<button
        class="icon-btn"
        class:on={now.liked}
        aria-label={now.liked ? `Remove from ${now.source === "spotify" ? "Liked Songs" : "Liked Files"}` : `Add to ${now.source === "spotify" ? "Liked Songs" : "Liked Files"}`}
        onclick={() => controls.toggleLike()}>
        <Icon name={now.liked ? "heartFilled" : "heart"} />
      </button>{/if}
    {:else}
      <span class="muted">Nothing playing</span>
    {/if}
  </div>

  <div class="controls">
    <div class="buttons">
      {#if show.shuffle}<button class="icon-btn" class:on={now?.shuffle} disabled={now ? !now.can.shuffle : false} aria-label="Shuffle" aria-pressed={!!now?.shuffle} onclick={() => controls.toggleShuffle()}><Icon name="shuffle" /></button>{/if}
      <button class="icon-btn" aria-label="Previous" onclick={() => controls.previous()}><Icon name="previous" size={20} /></button>
      <button class="play" aria-label={now?.playing ? "Pause" : "Play"} onclick={() => controls.toggle()}>
        <Icon name={now?.playing ? "pause" : "play"} size={18} />
      </button>
      <button class="icon-btn" aria-label="Next" onclick={() => controls.next()}><Icon name="next" size={20} /></button>
      {#if show.repeat}<button class="icon-btn" class:on={now && now.repeat !== "off"} disabled={now ? !now.can.repeat : false} aria-label="Repeat: {now?.repeat ?? 'off'}" onclick={() => controls.cycleRepeat()}>
        <Icon name={now?.repeat === "one" ? "repeatOne" : "repeat"} />
      </button>{/if}
    </div>
    <div class="seek">
      <span>{formatTime(now?.position ?? 0)}</span>
      <input
        type="range"
        aria-label="Position in song"
        min="0"
        max={now?.duration || 0}
        step="1"
        value={now?.position ?? 0}
        disabled={now ? !now.can.seek : false}
        title={now && !now.can.seek ? "Spotify doesn't let other apps jump within songs here. Use the Spotify app" : undefined}
        onchange={(e) => controls.seek(+e.currentTarget.value)} />
      <span>{formatTime(now?.duration ?? 0)}</span>
    </div>
  </div>

  <div class="right">
    {#if message}<span class="error ellipsis" title={message}>{message}</span>{/if}
    {#if now && show.source}
      <span class="tag" title={now.deviceName ? `Playing on ${now.deviceName}` : ""}>{now.source === "spotify" ? "Spotify" : "Local File"}</span>
    {/if}
    {#if show.devices && controls.source === "spotify" && spotify.connected}<DevicePicker />{/if}
    {#if show.speed && controls.source === "local"}<SpeedPicker />{/if}
    {#if show.queue}<button class="icon-btn" class:on={app.view.kind === "queue"} aria-label="Queue" title="Queue" onclick={toggleQueue}><Icon name="queue" /></button>{/if}
    {#if show.nowPlaying}<button class="icon-btn" aria-label="Open Now Playing" title="Now Playing" onclick={() => (app.nowPlayingOpen = !app.nowPlayingOpen)}><Icon name="disc" /></button>{/if}
    {#if show.volume && (now?.can.volume ?? true)}
    <button class="icon-btn" aria-label={now?.volume === 0 ? "Unmute" : "Mute"} onclick={() => controls.setVolume(now?.volume === 0 ? 0.8 : 0)}>
      <Icon name={now?.volume === 0 ? "mute" : "volume"} />
    </button>
    <input class="vol" type="range" aria-label="Volume" min="0" max="1" step="0.01" value={now?.volume ?? player.volume} onchange={(e) => controls.setVolume(+e.currentTarget.value)} oninput={(e) => controls.source === "local" && controls.setVolume(+e.currentTarget.value)} />
    {/if}
  </div>
</footer>

<style>
  footer {
    height: 88px;
    flex-shrink: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1fr);
    align-items: center;
    gap: 16px;
    padding: 0 18px;
    background: var(--panel);
    border-top: 1px solid var(--line);
  }
  .now {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .cover-btn {
    border: 0;
    padding: 0;
    background: none;
    border-radius: calc(8px * var(--r, 1));
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .title {
    font-weight: 600;
  }
  .artist {
    border: 0;
    padding: 0;
    background: none;
    text-align: left;
    font-size: 12px;
    color: var(--muted);
  }
  .artist:hover {
    color: var(--text);
    text-decoration: underline;
  }
  .controls {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .buttons {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .play {
    width: 44px;
    height: 44px;
    border-radius: calc(22px * var(--r, 1));
    border: 0;
    background: var(--accent);
    color: var(--on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .seek {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    font-size: 11px;
    color: var(--muted);
  }
  .seek input {
    flex: 1;
  }
  .right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    min-width: 0;
  }
  .tag {
    font-size: 11px;
    color: var(--muted);
    padding: 3px 8px;
    border: 1px solid var(--line);
    border-radius: calc(6px * var(--r, 1));
    white-space: nowrap;
  }
  .error {
    font-size: 12px;
    color: #ff8a8a;
    min-width: 0;
  }
  .vol {
    width: 96px;
    flex-shrink: 0;
  }
</style>
