<script lang="ts">
  // The Mini-Player: the whole window shrinks to this always-on-top player.
  // Small is a slim bar; Large adds bigger art, times, volume and the next song.
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import { app, formatTime } from "$lib/state.svelte";
  import { controls } from "$lib/controls.svelte";
  import { player } from "$lib/player.svelte";
  import { spotify, artistNames } from "$lib/spotify.svelte";
  import { leaveMini, setMiniSize } from "$lib/system";

  const now = $derived(controls.now);
  const large = $derived(app.settings.miniSize === "large");
  const progress = $derived(now?.duration ? Math.min(100, (now.position / now.duration) * 100) : 0);

  const next = $derived.by(() => {
    if (controls.source === "spotify") {
      const t = spotify.queue[0];
      return t ? { title: t.name, artist: artistNames(t) } : null;
    }
    const f = player.upNext[0];
    return f ? { title: f.title, artist: f.artist } : null;
  });

  $effect(() => {
    // Only ask Spotify for its queue when the next song is shown.
    if (large && controls.source === "spotify") {
      spotify.playback?.item?.uri;
      spotify.loadQueue();
    }
  });

  function setVolume(e: Event & { currentTarget: HTMLInputElement }, live: boolean) {
    if (!live || controls.source === "local") controls.setVolume(+e.currentTarget.value);
  }
</script>

{#snippet seek()}
  <input
    class="seek"
    type="range"
    aria-label="Position in song"
    min="0"
    max={now?.duration || 0}
    step="1"
    value={now?.position ?? 0}
    disabled={!now?.duration || !now.can.seek}
    style="--p:{progress}%"
    onchange={(e) => controls.seek(+e.currentTarget.value)} />
{/snippet}

{#snippet like()}
  {#if now?.can.like ?? true}<button class="icon-btn" class:on={now?.liked} disabled={!now} aria-label={now?.liked ? "Remove from Liked" : "Add to Liked"} onclick={() => controls.toggleLike()}>
    <Icon name={now?.liked ? "heartFilled" : "heart"} size={16} />
  </button>{/if}
{/snippet}

{#snippet transport()}
  <button class="icon-btn" aria-label="Previous" onclick={() => controls.previous()}><Icon name="previous" size={16} /></button>
  <button class="play" aria-label={now?.playing ? "Pause" : "Play"} onclick={() => controls.toggle()}><Icon name={now?.playing ? "pause" : "play"} size={16} /></button>
  <button class="icon-btn" aria-label="Next" onclick={() => controls.next()}><Icon name="next" size={16} /></button>
{/snippet}

{#snippet windowButtons()}
  <button class="icon-btn small" aria-label={large ? "Make the Mini-Player smaller" : "Make the Mini-Player bigger"} title={large ? "Smaller" : "Bigger"} onclick={() => setMiniSize(large ? "small" : "large")}>
    <Icon name={large ? "up" : "down"} size={14} />
  </button>
  <button class="icon-btn small" aria-label="Back to the full window" title="Full window" onclick={leaveMini}><Icon name="expand" size={14} /></button>
{/snippet}

{#if large}
  <div class="mini large glass-pane" data-tauri-drag-region>
    <div class="top" data-tauri-drag-region>
      <Cover path={now?.coverPath} url={now?.bigCoverUrl ?? now?.coverUrl} size={104} radius={10} />
      <div class="text" data-tauri-drag-region>
        <span class="title big ellipsis" data-tauri-drag-region>{now?.title ?? "Nothing playing"}</span>
        <span class="artist ellipsis" data-tauri-drag-region>{now?.artist ?? ""}</span>
        {#if now?.album}<span class="artist ellipsis" data-tauri-drag-region>{now.album}</span>{/if}
      </div>
      <div class="win">{@render windowButtons()}</div>
    </div>
    <div class="times" data-tauri-drag-region>
      <span>{formatTime(now?.position ?? 0)}</span>
      {@render seek()}
      <span>{formatTime(now?.duration ?? 0)}</span>
    </div>
    <div class="controls" data-tauri-drag-region>
      {@render like()}
      {@render transport()}
      <span class="spacer" data-tauri-drag-region></span>
      {#if now?.can.volume ?? true}
      <button class="icon-btn" aria-label={now?.volume === 0 ? "Unmute" : "Mute"} onclick={() => controls.setVolume(now?.volume === 0 ? 0.8 : 0)}>
        <Icon name={now?.volume === 0 ? "mute" : "volume"} size={16} />
      </button>
      <input class="vol" type="range" aria-label="Volume" min="0" max="1" step="0.01" value={now?.volume ?? player.volume} onchange={(e) => setVolume(e, false)} oninput={(e) => setVolume(e, true)} />
      {/if}
    </div>
    <div class="next muted ellipsis" data-tauri-drag-region>
      {#if next}Next: <b>{next.title}</b> · {next.artist}{:else}Nothing next in the queue{/if}
    </div>
  </div>
{:else}
  <div class="mini glass-pane" data-tauri-drag-region>
    <Cover path={now?.coverPath} url={now?.coverUrl} size={56} radius={8} />
    <div class="text" data-tauri-drag-region>
      <span class="title ellipsis" data-tauri-drag-region>{now?.title ?? "Nothing playing"}</span>
      <span class="artist ellipsis" data-tauri-drag-region title={next ? `Next: ${next.title} · ${next.artist}` : undefined}>{now?.artist ?? ""}</span>
    </div>
    {@render like()}
    {@render transport()}
    <div class="win col">{@render windowButtons()}</div>
    <div class="strip">{@render seek()}</div>
  </div>
{/if}

<style>
  .mini {
    position: relative;
    height: 100vh;
    padding: 10px 8px 12px 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--panel);
    border: 1px solid var(--line);
    overflow: hidden;
  }
  .mini.large {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 12px 14px;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 0;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .title {
    font-weight: 600;
  }
  .title.big {
    font-size: 16px;
  }
  .artist {
    font-size: 12px;
    color: var(--muted);
  }
  .win {
    display: flex;
    gap: 2px;
    align-self: flex-start;
  }
  .win.col {
    flex-direction: column;
    align-self: center;
  }
  .times {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .times .seek {
    flex: 1;
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .spacer {
    flex: 1;
    align-self: stretch;
  }
  .vol {
    width: 96px;
  }
  .next {
    font-size: 12px;
  }
  .next b {
    color: var(--text);
    font-weight: 600;
  }
  /* Small: the seek bar is a thin strip along the bottom edge. */
  .strip {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 10px;
    display: flex;
    align-items: flex-end;
  }
  .strip .seek {
    width: 100%;
    margin: 0;
  }
  .seek {
    -webkit-appearance: none;
    appearance: none;
    height: 10px;
    background: transparent;
    cursor: pointer;
  }
  .seek::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: calc(2px * var(--r, 1));
    background: linear-gradient(to right, var(--accent) var(--p), var(--line) var(--p));
  }
  .seek::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 10px;
    height: 10px;
    margin-top: -3px;
    border-radius: 50%;
    background: var(--accent);
    opacity: 0;
    transition: opacity 0.15s;
  }
  .seek:hover::-webkit-slider-thumb,
  .seek:focus-visible::-webkit-slider-thumb {
    opacity: 1;
  }
  .strip .seek::-webkit-slider-runnable-track {
    border-radius: 0;
  }
  .play {
    width: 40px;
    height: 40px;
    border-radius: calc(20px * var(--r, 1));
    border: 0;
    background: var(--accent);
    color: var(--on-accent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .icon-btn {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
  }
  .icon-btn.small {
    width: 26px;
    height: 26px;
  }
  .icon-btn.on {
    color: var(--accent);
  }
</style>
