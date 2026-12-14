<script lang="ts">
  // The My Files tab: songs, artists, albums and Liked Files, with search.
  import Icon from "./Icon.svelte";
  import SongList from "./SongList.svelte";
  import CardRow from "./CardRow.svelte";
  import DuplicatesView from "./DuplicatesView.svelte";
  import { app } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";

  let { list }: { list: "songs" | "artists" | "albums" | "liked" | "duplicates" } = $props();
  let query = $state("");
  // Search after a short pause in typing, not on every key.
  let q = $state("");
  let typing: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const next = query.trim().toLowerCase();
    clearTimeout(typing);
    typing = setTimeout(() => (q = next), app.files.length > 2000 ? 200 : 60);
    return () => clearTimeout(typing);
  });
  const match = (...parts: string[]) => !q || parts.some((p) => p.toLowerCase().includes(q));

  let shown = $state<import("$lib/types").LocalFile[] | undefined>();
  const songs = $derived.by(() => {
    // The library is sorted once (in app.sortedFiles); searching only filters.
    const base = list === "liked" ? app.filesFor(app.data.likedFiles) : app.sortedFiles;
    return q ? base.filter((f) => match(f.title, f.artist, f.album)) : base;
  });

  const tabs = [
    { id: "songs", label: "Songs" },
    { id: "artists", label: "Artists" },
    { id: "albums", label: "Albums" },
    { id: "liked", label: "Liked Files" },
    { id: "duplicates", label: "Duplicates" },
  ] as const;
</script>

<div class="page">
  <div class="top">
    <div class="tabs" role="tablist">
      {#each tabs as t}
        <button role="tab" aria-selected={list === t.id} class:active={list === t.id} onclick={() => app.go({ kind: "files", list: t.id })}>{t.label}</button>
      {/each}
    </div>
    {#if list !== "duplicates"}
    <label class="search">
      <Icon name="search" size={16} />
      <input placeholder="Search your music files" aria-label="Search your music files" bind:value={query} />
    </label>
    {/if}
  </div>

  <div class="title-row">
    <div>
      <h1>{tabs.find((t) => t.id === list)?.label}</h1>
      <p class="muted">
        {#if app.scanning}Reading your Music Folder…
        {:else if app.scanError}{app.scanError}
        {:else}{app.files.length} files in {app.settings.musicFolder}{/if}
      </p>
    </div>
    {#if (list === "songs" || list === "liked") && songs.length > 0}
      <button class="pill primary" onclick={() => player.playList(shown ?? songs)}><Icon name="play" size={14} />Play all</button>
    {/if}
  </div>

  {#if list === "duplicates"}
    <DuplicatesView />
  {:else if list === "songs" || list === "liked"}
    <SongList files={songs} listKey={q ? null : `files:${list}`} bind:shown likedFilter={list !== "liked"} customLabel={list === "liked" ? "Recently liked" : "Artist, then album"} single={!!q} empty={list === "liked" ? "Press ♥ on a song to add it to Liked Files." : q ? "No songs match your search." : "No music files found. Choose your Music Folder in Settings."} />
  {:else}
    <div class="cards">
      {#if list === "artists"}
        <CardRow
          round
          cards={app.artists.filter((a) => match(a.name)).map((a) => ({
            key: a.name,
            title: a.name,
            subtitle: `${a.count} song${a.count === 1 ? "" : "s"}`,
            coverPath: a.coverPath,
            open: () => app.go({ kind: "artist", name: a.name }),
          }))} />
      {:else}
        <CardRow
          cards={app.albums.filter((a) => match(a.name, a.artist)).map((a) => ({
            key: a.name + a.artist,
            title: a.name,
            subtitle: a.artist,
            coverPath: a.coverPath,
            open: () => app.go({ kind: "album", name: a.name, artist: a.artist }),
          }))} />
      {/if}
    </div>
  {/if}
</div>

<style>
  .page {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 22px 28px 12px;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }
  .tabs {
    display: flex;
    gap: 6px;
  }
  .tabs button {
    height: 34px;
    padding: 0 14px;
    border-radius: calc(17px * var(--r, 1));
    border: 0;
    background: var(--panel-2);
    font-weight: 600;
    font-size: 13px;
  }
  .tabs button.active {
    background: var(--text);
    color: var(--bg);
  }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 300px;
    height: 40px;
    padding: 0 14px;
    border-radius: calc(20px * var(--r, 1));
    background: var(--panel);
    color: var(--muted);
  }
  .search input {
    flex: 1;
    border: 0;
    background: transparent;
    outline: none;
    color: var(--text);
  }
  .title-row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
  }
  h1 {
    font-size: 32px;
    letter-spacing: -0.02em;
  }
  .title-row p {
    margin: 4px 0 0;
    font-size: 13px;
  }
  .cards {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
</style>
