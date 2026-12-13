<script lang="ts">
  // A list of Local Files. Only the rows on screen are drawn, so a big
  // Music Folder stays light. Clicking a song plays the list from there
  // (or, for search results, just that song).
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import { app, formatTime } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import type { LocalFile } from "$lib/types";

  let {
    files,
    playlistId = null,
    showAlbum = true,
    empty = "No songs here yet.",
    single = false,
  }: {
    files: LocalFile[];
    playlistId?: string | null;
    showAlbum?: boolean;
    empty?: string;
    /** Search results: clicking a song plays just that song, not the songs below it. */
    single?: boolean;
  } = $props();

  function playAt(i: number) {
    if (single) player.playOne(files[i]);
    else player.playList(files, i);
  }

  const rowH = $derived(app.settings.compact ? 40 : 56);
  const coverSize = $derived(app.settings.compact ? 28 : 40);

  let scrollTop = $state(0);
  let height = $state(600);
  const start = $derived(Math.max(0, Math.floor(scrollTop / rowH) - 6));
  const end = $derived(Math.min(files.length, Math.ceil((scrollTop + height) / rowH) + 6));
  const visible = $derived(files.slice(start, end).map((f, i) => ({ f, i: start + i })));

  const currentPath = $derived(player.current?.path);

  // Columns chosen in Settings → Layout.
  const cols = $derived(app.settings.songColumns);
  const withAlbum = $derived(showAlbum && cols.album);
  const mainCols = $derived([cols.number && "40px", "minmax(0, 3fr)", withAlbum && "minmax(0, 2fr)"].filter(Boolean).join(" "));
  const sideCols = $derived(["36px", cols.time && "52px", "36px"].filter(Boolean).join(" "));
  const dbl = $derived(app.settings.doubleClickToPlay);

  // The "⋯" menu for one song.
  let menu = $state<{ file: LocalFile; x: number; y: number } | null>(null);
  function openMenu(e: MouseEvent, file: LocalFile) {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { file, x: Math.min(r.left, window.innerWidth - 240), y: Math.min(r.bottom, window.innerHeight - 320) };
  }
  function closeMenu() {
    menu = null;
  }
</script>

<svelte:window onclick={closeMenu} onkeydown={(e) => e.key === "Escape" && closeMenu()} />

{#if files.length === 0}
  <p class="empty muted">{empty}</p>
{:else}
  <div class="head" style="grid-template-columns:{mainCols} {sideCols}">
    {#if cols.number}<span>#</span>{/if}<span>Title</span>{#if withAlbum}<span>Album</span>{/if}<span></span>{#if cols.time}<span class="r">Time</span>{/if}<span></span>
  </div>
  <div class="scroller" bind:clientHeight={height} onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}>
    <div style="height:{files.length * rowH}px;position:relative">
      {#each visible as { f, i } (f.path + i)}
        {@const isCur = f.path === currentPath}
        {@const liked = app.likedSet.has(f.path)}
        <div class="row" class:cur={isCur} style="top:{i * rowH}px;height:{rowH}px;grid-template-columns:minmax(0, 1fr) {sideCols}">
          <button
            class="main"
            style="grid-template-columns:{mainCols}"
            onclick={() => !dbl && playAt(i)}
            ondblclick={() => dbl && playAt(i)}
            onkeydown={(e) => dbl && e.key === "Enter" && playAt(i)}
            aria-label="Play {f.title} by {f.artist}">
            {#if cols.number}
              <span class="num">
                {#if isCur && player.playing}<Icon name="play" size={12} />{:else}{i + 1}{/if}
              </span>
            {/if}
            <span class="title-cell">
              {#if cols.cover}<Cover path={f.path} size={coverSize} radius={5} />{/if}
              <span class="tt">
                <span class="title ellipsis">{f.title}</span>
                {#if !app.settings.compact}<span class="artist ellipsis">{f.artist}</span>{/if}
              </span>
            </span>
            {#if withAlbum}<span class="album ellipsis">{f.album}</span>{/if}
          </button>
          <button class="icon-btn like" class:on={liked} class:show={liked} aria-label={liked ? "Remove from Liked Files" : "Add to Liked Files"} onclick={() => app.toggleLike(f.path)}>
            <Icon name={liked ? "heartFilled" : "heart"} size={16} />
          </button>
          {#if cols.time}<span class="time muted">{formatTime(f.durationSecs)}</span>{/if}
          <button class="icon-btn more" aria-label="More options for {f.title}" onclick={(e) => openMenu(e, f)}>
            <Icon name="more" size={16} />
          </button>
        </div>
      {/each}
    </div>
  </div>
{/if}

{#if menu}
  {@const m = menu}
  <div class="menu" role="menu" tabindex="-1" style="left:{m.x}px;top:{m.y}px" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <button role="menuitem" onclick={() => { player.playNext(m.file); closeMenu(); }}>Play next</button>
    <button role="menuitem" onclick={() => { app.go({ kind: "artist", name: m.file.artist }); closeMenu(); }}>Go to artist</button>
    <button role="menuitem" onclick={() => { app.go({ kind: "album", name: m.file.album, artist: m.file.artist }); closeMenu(); }}>Go to album</button>
    <button role="menuitem" onclick={() => { app.editingPath = m.file.path; closeMenu(); }}>Edit details…</button>
    {#if playlistId}
      <button role="menuitem" onclick={() => { app.removeFromPlaylist(playlistId, m.file.path); closeMenu(); }}>Remove from this playlist</button>
    {/if}
    <div class="sep"></div>
    <div class="label">Add to File Playlist</div>
    {#each app.data.filePlaylists.filter((p) => p.id !== playlistId) as p (p.id)}
      <button role="menuitem" class="ellipsis" onclick={() => { app.addToPlaylist(p.id, m.file.path); closeMenu(); }}>{p.name}</button>
    {:else}
      <div class="label">Make one with + in the sidebar</div>
    {/each}
  </div>
{/if}

<style>
  .empty {
    padding: 24px 12px;
  }
  .head,
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 36px 52px 36px;
    align-items: center;
  }
  .head {
    grid-template-columns: 40px minmax(0, 3fr) minmax(0, 2fr) 36px 52px 36px;
    padding: 0 12px 8px;
    font-size: 12px;
    color: var(--muted);
    border-bottom: 1px solid var(--line);
  }
  .r {
    text-align: right;
  }
  .scroller {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .row {
    position: absolute;
    left: 0;
    right: 0;
    padding-right: 6px;
    border-radius: calc(8px * var(--r, 1));
  }
  .row:hover {
    background: var(--hover);
  }
  .row.cur .title,
  .row.cur .num {
    color: var(--accent);
  }
  .main {
    display: grid;
    grid-template-columns: 40px minmax(0, 3fr) minmax(0, 2fr);
    align-items: center;
    height: 100%;
    border: 0;
    background: none;
    text-align: left;
    padding: 0 0 0 12px;
    min-width: 0;
  }
  .num {
    color: var(--muted);
    font-size: 13px;
  }
  .title-cell {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .tt {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .title {
    font-weight: 600;
  }
  .artist,
  .album {
    font-size: 12px;
    color: var(--muted);
    padding-right: 12px;
  }
  .album {
    font-size: 13px;
  }
  .time {
    text-align: right;
    font-size: 13px;
  }
  .like,
  .more {
    width: 32px;
    height: 32px;
    opacity: 0;
  }
  .row:hover .like,
  .row:hover .more,
  .like.show,
  .like:focus-visible,
  .more:focus-visible {
    opacity: 1;
  }
  .menu {
    position: fixed;
    z-index: 50;
    width: 230px;
    max-height: 300px;
    overflow-y: auto;
    padding: 6px;
    border-radius: calc(10px * var(--r, 1));
    background: var(--panel-2);
    border: 1px solid var(--line);
    box-shadow: 0 12px 32px var(--shadow);
    display: flex;
    flex-direction: column;
  }
  .menu button {
    border: 0;
    background: none;
    text-align: left;
    padding: 8px 10px;
    border-radius: calc(6px * var(--r, 1));
  }
  .menu button:hover {
    background: var(--hover);
  }
  .label {
    padding: 6px 10px 4px;
    font-size: 11px;
    color: var(--muted);
  }
  .sep {
    height: 1px;
    background: var(--line);
    margin: 4px 0;
  }
</style>
