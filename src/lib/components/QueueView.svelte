<script lang="ts">
  // The Queue page: what's playing and everything coming up. For Local Files
  // the upcoming songs can be dragged into a new order (or moved with the
  // arrow buttons), removed, or cleared. Spotify's queue can only be viewed:
  // Spotify doesn't let other apps reorder or remove songs from it.
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import { app, formatTime } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { spotify, pickImage, artistNames } from "$lib/spotify.svelte";
  import { controls } from "$lib/controls.svelte";

  const now = $derived(controls.now);
  const isSpotify = $derived(controls.source === "spotify");

  $effect(() => {
    if (isSpotify) {
      spotify.playback?.item?.uri;
      spotify.loadQueue();
    }
  });

  // Upcoming Local Files: only the rows on screen are drawn (a queue can hold a whole library).
  const rowH = 56;
  const first = $derived(player.index + 1);
  const count = $derived(Math.max(0, player.queue.length - first));
  let scrollTop = $state(0);
  let height = $state(500);
  const start = $derived(Math.max(0, Math.floor(scrollTop / rowH) - 6));
  const end = $derived(Math.min(count, Math.ceil((scrollTop + height) / rowH) + 6));
  const rows = $derived(
    Array.from({ length: Math.max(0, end - start) }, (_, k) => {
      const n = start + k; // 0 = the next song
      const q = first + n; // its place in the whole queue
      return { n, q, file: app.byPath.get(player.queue[q]) };
    }),
  );

  // Dragging a row to a new place.
  let dragFrom = $state<number | null>(null);
  let dropAt = $state<number | null>(null);
  function drop(q: number) {
    if (dragFrom != null) player.moveInQueue(dragFrom, q);
    dragFrom = null;
    dropAt = null;
  }
</script>

<div class="page">
  <div class="title-row">
    <div>
      <h1>Queue</h1>
      <p class="muted">
        {#if isSpotify}Playing from Spotify. Spotify doesn't let other apps change its queue, so it can only be viewed here.
        {:else if count > 0}{count} {count === 1 ? "song" : "songs"} coming up. Drag songs to change the order.
        {:else}Nothing coming up.{/if}
      </p>
    </div>
    {#if !isSpotify && count > 0}
      <button class="pill" onclick={() => player.clearUpcoming()}><Icon name="trash" size={14} />Clear upcoming</button>
    {/if}
  </div>

  {#if now}
    <div class="label">Now playing</div>
    <div class="current">
      <Cover path={now.coverPath} url={now.coverUrl} size={48} radius={6} />
      <div class="tt"><span class="title ellipsis">{now.title}</span><span class="artist ellipsis">{now.artist}</span></div>
      <span class="time muted">{formatTime(now.duration)}</span>
    </div>
  {/if}

  <div class="label">Next up</div>
  {#if isSpotify}
    <div class="list static">
      {#each spotify.queue as t, i (t.uri + i)}
        <div class="row">
          <span class="num muted">{i + 1}</span>
          <Cover url={pickImage(t.album?.images, 64)} size={40} radius={5} />
          <div class="tt"><span class="title ellipsis">{t.name}</span><span class="artist ellipsis">{artistNames(t)}</span></div>
          <span class="time muted">{formatTime(t.duration_ms / 1000)}</span>
        </div>
      {:else}
        <p class="muted empty">Nothing in Spotify's queue.</p>
      {/each}
    </div>
  {:else if count === 0}
    <p class="muted empty">Pick songs in My Files, or use "Play next" or "Add to queue" in a song's ⋯ menu.</p>
  {:else}
    <div class="scroller" bind:clientHeight={height} onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}>
      <div style="height:{count * rowH}px;position:relative">
        {#each rows as { n, q, file } (player.queue[q] + q)}
          <div
            class="row"
            class:dragging={dragFrom === q}
            class:drop-above={dropAt === q && dragFrom != null && dragFrom > q}
            class:drop-below={dropAt === q && dragFrom != null && dragFrom < q}
            style="top:{n * rowH}px;height:{rowH}px"
            role="listitem"
            draggable="true"
            ondragstart={(e) => { dragFrom = q; e.dataTransfer?.setData("text/plain", String(q)); }}
            ondragover={(e) => { e.preventDefault(); dropAt = q; }}
            ondragend={() => { dragFrom = null; dropAt = null; }}
            ondrop={(e) => { e.preventDefault(); drop(q); }}>
            <span class="grip muted" aria-hidden="true"><Icon name="grip" size={16} /></span>
            <button class="main" aria-label="Play {file?.title ?? 'this song'}" onclick={() => player.playQueueAt(q)}>
              <Cover path={file?.path ?? null} size={40} radius={5} />
              <span class="tt"><span class="title ellipsis">{file?.title ?? "Missing file"}</span><span class="artist ellipsis">{file?.artist ?? ""}</span></span>
            </button>
            <span class="time muted">{formatTime(file?.durationSecs ?? 0)}</span>
            <button class="icon-btn" aria-label="Move {file?.title} up" disabled={n === 0} onclick={() => player.moveInQueue(q, q - 1)}><Icon name="up" size={16} /></button>
            <button class="icon-btn" aria-label="Move {file?.title} down" disabled={n === count - 1} onclick={() => player.moveInQueue(q, q + 1)}><Icon name="down" size={16} /></button>
            <button class="icon-btn" aria-label="Remove {file?.title} from the queue" onclick={() => player.removeFromQueue(q)}><Icon name="close" size={16} /></button>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .page {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 22px 28px 12px;
  }
  .title-row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 8px;
  }
  .label {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
    margin-top: 6px;
  }
  .current {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border-radius: calc(10px * var(--r, 1));
    background: var(--panel);
  }
  .current .title {
    color: var(--accent);
  }
  .scroller {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .list.static {
    overflow-y: auto;
    min-height: 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 6px 0 4px;
    border-radius: calc(8px * var(--r, 1));
  }
  .scroller .row {
    position: absolute;
    left: 0;
    right: 0;
  }
  .list.static .row {
    height: 56px;
    padding-left: 12px;
    gap: 12px;
  }
  .row:hover {
    background: var(--hover);
  }
  .row.dragging {
    opacity: 0.4;
  }
  .row.drop-above {
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .row.drop-below {
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .grip {
    cursor: grab;
    display: flex;
    padding: 0 2px;
  }
  .main {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    padding: 0;
    cursor: pointer;
  }
  .tt {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .title {
    font-weight: 600;
  }
  .artist {
    font-size: 12px;
    color: var(--muted);
  }
  .num {
    width: 20px;
    font-size: 13px;
    text-align: right;
  }
  .time {
    font-size: 13px;
    width: 44px;
    text-align: right;
  }
  .icon-btn {
    width: 32px;
    height: 32px;
  }
  .icon-btn:disabled {
    opacity: 0.3;
  }
  .empty {
    padding: 8px 0;
  }
</style>
