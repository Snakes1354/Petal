<script lang="ts">
  // A list of Local Files. Only the rows on screen are drawn, so a big
  // Music Folder stays light. Clicking a song plays the list from there
  // (or, for search results, just that song).
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import { app, formatTime } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { stats } from "$lib/stats.svelte";
  import { SONG_SORTS, sortSongs, formatLabel, type SongSort, type SongSortBy } from "$lib/songSort";
  import type { LocalFile } from "$lib/types";

  let {
    files: all,
    playlistId = null,
    showAlbum = true,
    empty = "No songs here yet.",
    single = false,
    listKey = null,
    customLabel = "Custom order",
    likedFilter = true,
    shown = $bindable(),
  }: {
    files: LocalFile[];
    playlistId?: string | null;
    showAlbum?: boolean;
    empty?: string;
    /** Search results: clicking a song plays just that song, not the songs below it. */
    single?: boolean;
    /** Where this list's sort is remembered; without one it's forgotten when you leave. */
    listKey?: string | null;
    /** What the list's own order is called in the sort menu. */
    customLabel?: string;
    /** Offer "Liked only" (pointless on Liked Files itself). */
    likedFilter?: boolean;
    /** The songs as shown (sorted and filtered), for the page's Play button. */
    shown?: LocalFile[];
  } = $props();

  // ---- Sort and filter ----
  let looseSort = $state<SongSort>({ by: "custom", desc: false });
  const sort = $derived(listKey ? app.listSort(listKey) : looseSort);
  function setSort(s: SongSort) {
    if (listKey) app.setListSort(listKey, s);
    else looseSort = s;
  }
  function pickSort(by: SongSortBy) {
    setSort({ by, desc: SONG_SORTS.find((s) => s.id === by)?.desc ?? false });
  }
  /** Clicking a column name: A→Z, then Z→A, then back to the list's own order. */
  function clickHead(by: SongSortBy) {
    const first = SONG_SORTS.find((s) => s.id === by)?.desc ?? false;
    if (sort.by !== by) setSort({ by, desc: first });
    else if (sort.desc === first) setSort({ by, desc: !first });
    else setSort({ by: "custom", desc: false });
  }
  function ariaSort(by: SongSortBy) {
    return sort.by === by ? (sort.desc ? "descending" : "ascending") : "none";
  }

  let likedOnly = $state(false);
  let format = $state("");
  // A different list starts unfiltered.
  let lastList = "";
  $effect.pre(() => {
    const id = listKey ?? `${playlistId}`;
    if (id !== lastList) {
      lastList = id;
      likedOnly = false;
      format = "";
    }
  });
  const formats = $derived([...new Set(all.map((f) => formatLabel(f.format)))].sort());
  const filtered = $derived(
    likedOnly || format
      ? all.filter((f) => (!likedOnly || app.likedSet.has(f.path)) && (!format || formatLabel(f.format) === format))
      : all,
  );
  const files = $derived(sortSongs(filtered, sort, () => stats.perFile()));
  $effect.pre(() => {
    shown = files;
  });
  const isFiltered = $derived(likedOnly || !!format);
  function clearFilters() {
    likedOnly = false;
    format = "";
  }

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

{#if all.length === 0}
  <p class="empty muted">{empty}</p>
{:else}
  <div class="tools">
    <label class="sortby">
      <Icon name="sort" size={15} />
      <span class="sr">Sort by</span>
      <select aria-label="Sort by" value={sort.by} onchange={(e) => pickSort(e.currentTarget.value as SongSortBy)}>
        {#each SONG_SORTS as s (s.id)}
          <option value={s.id}>{s.id === "custom" ? customLabel : s.label}</option>
        {/each}
      </select>
    </label>
    <button
      class="icon-btn dir"
      aria-label={sort.desc ? "Order: reversed. Click to put it back" : "Order: normal. Click to reverse"}
      title="Reverse the order"
      onclick={() => setSort({ by: sort.by, desc: !sort.desc })}>
      <Icon name={sort.desc ? "down" : "up"} size={15} />
    </button>
    {#if likedFilter}
      <button class="pill small" class:active={likedOnly} aria-pressed={likedOnly} onclick={() => (likedOnly = !likedOnly)}>
        <Icon name={likedOnly ? "heartFilled" : "heart"} size={13} />Liked only
      </button>
    {/if}
    {#if formats.length > 1 || format}
      <select class="small" aria-label="File type" bind:value={format}>
        <option value="">All file types</option>
        {#each formats as f (f)}<option value={f}>{f} only</option>{/each}
      </select>
    {/if}
    {#if isFiltered}
      <span class="count muted" role="status">Showing {files.length} of {all.length}</span>
      <button class="link" onclick={clearFilters}>Clear filters</button>
    {/if}
  </div>
  <div class="head" style="grid-template-columns:{mainCols} {sideCols}">
    {#if cols.number}<span>#</span>{/if}<span aria-sort={ariaSort("title")}><button class="hbtn" class:on={sort.by === "title"} onclick={() => clickHead("title")}>Title{#if sort.by === "title"}<Icon name={sort.desc ? "down" : "up"} size={12} />{/if}</button></span>{#if withAlbum}<span aria-sort={ariaSort("album")}><button class="hbtn" class:on={sort.by === "album"} onclick={() => clickHead("album")}>Album{#if sort.by === "album"}<Icon name={sort.desc ? "down" : "up"} size={12} />{/if}</button></span>{/if}<span></span>{#if cols.time}<span class="r" aria-sort={ariaSort("time")}><button class="hbtn" class:on={sort.by === "time"} onclick={() => clickHead("time")}>{#if sort.by === "time"}<Icon name={sort.desc ? "down" : "up"} size={12} />{/if}Time</button></span>{/if}<span></span>
  </div>
  {#if files.length === 0}
    <p class="empty muted">No songs match these filters. <button class="link" onclick={clearFilters}>Clear filters</button></p>
  {/if}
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
  .tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 0 12px 10px;
    font-size: 13px;
  }
  .sortby {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .tools select {
    height: 30px;
    padding: 0 8px;
    border-radius: calc(8px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--panel-2);
    color: var(--text);
    font-size: 13px;
  }
  .dir {
    width: 28px;
    height: 28px;
  }
  .pill.small {
    font-size: 12px;
    padding: 4px 10px;
  }
  .pill.active {
    color: var(--accent);
    border-color: var(--accent);
  }
  .count {
    margin-left: 4px;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    font-size: 13px;
    text-decoration: underline;
  }
  .hbtn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border: 0;
    background: none;
    padding: 0;
    color: inherit;
    font-size: inherit;
  }
  .hbtn:hover,
  .hbtn.on {
    color: var(--text);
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
