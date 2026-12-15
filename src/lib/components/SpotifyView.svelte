<script lang="ts">
  import Icon from "./Icon.svelte";
  import CardRow from "./CardRow.svelte";
  import SpotifyTrackList from "./SpotifyTrackList.svelte";
  import SpotifyFree from "./SpotifyFree.svelte";
  import SpotifyConnect from "./SpotifyConnect.svelte";
  import { app } from "$lib/state.svelte";
  import { spotify, pickImage, playlistTotal, artistNames, type SpTrack } from "$lib/spotify.svelte";

  let { tab = "playlists" }: { tab?: "playlists" | "liked" | "search" } = $props();

  // ---- Liked Songs ----
  $effect(() => {
    if (tab === "liked" && spotify.connected && spotify.liked.length === 0) spotify.loadMoreLiked(true);
  });

  // ---- New Spotify Playlist ----
  let naming = $state(false);
  let newName = $state("");
  async function create() {
    naming = false;
    try {
      const p = await spotify.createPlaylist(newName);
      newName = "";
      app.go({ kind: "spPlaylist", id: p.id });
    } catch (e) {
      spotify.error = String((e as Error).message ?? e);
    }
  }

  // ---- Search ----
  let query = $state("");
  let results = $state<Awaited<ReturnType<typeof spotify.search>> | null>(null);
  let searching = $state(false);
  let searchError = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function onSearchInput() {
    clearTimeout(timer);
    const q = query.trim();
    if (!q) {
      results = null;
      return;
    }
    timer = setTimeout(async () => {
      searching = true;
      searchError = null;
      try {
        const r = await spotify.search(q);
        if (query.trim() === q) results = r;
      } catch (e) {
        searchError = String((e as Error).message ?? e);
      } finally {
        searching = false;
      }
    }, 350);
  }
  const songs = $derived<SpTrack[]>((results?.tracks?.items ?? []).filter(Boolean));

  const tabs = [
    { id: "playlists", label: "Playlists" },
    { id: "liked", label: "Liked Songs" },
    { id: "search", label: "Search" },
  ] as const;
</script>

{#if spotify.free}
  <SpotifyFree />
{:else if spotify.checking}
  <p class="muted pad">Checking your Spotify sign-in…</p>
{:else if !spotify.connected}
  <SpotifyConnect />
{:else}
  <div class="page" class:fixed={tab === "liked"}>
    <div class="top">
      <div class="tabs" role="tablist">
        {#each tabs as t}
          <button role="tab" aria-selected={tab === t.id} class:active={tab === t.id} onclick={() => app.go({ kind: "spotify", tab: t.id })}>{t.label}</button>
        {/each}
      </div>
      {#if spotify.profile?.product && spotify.profile.product !== "premium"}
        <span class="warn">Playing needs Spotify Premium. This account is {spotify.profile.product}.</span>
      {/if}
    </div>

    {#if spotify.error}<p class="error">{spotify.error}</p>{/if}

    {#if tab === "playlists"}
      <div class="title-row">
        <h1>Your playlists</h1>
        {#if naming}
          <form onsubmit={(e) => { e.preventDefault(); create(); }}>
            <!-- svelte-ignore a11y_autofocus -->
            <input class="name" autofocus placeholder="Playlist name" aria-label="New Spotify Playlist name" bind:value={newName} onkeydown={(e) => e.key === "Escape" && (naming = false)} />
            <button class="pill primary" type="submit">Create</button>
          </form>
        {:else}
          <button class="pill" onclick={() => (naming = true)}><Icon name="plus" size={15} />New playlist</button>
        {/if}
      </div>
      {#if !spotify.playlistsLoaded}
        <p class="muted">Loading your playlists…</p>
      {:else}
        <CardRow
          cards={[
            { key: "liked", title: "Liked Songs", subtitle: "Your saved songs", coverUrl: null, open: () => app.go({ kind: "spotify", tab: "liked" }) },
            ...spotify.playlists.map((p) => ({
              key: p.id,
              title: p.name,
              subtitle: `${playlistTotal(p)} songs · ${p.owner.display_name ?? "Spotify"}`,
              coverUrl: pickImage(p.images, 300),
              open: () => app.go({ kind: "spPlaylist", id: p.id }),
            })),
          ]} />
      {/if}
    {:else if tab === "liked"}
      <div class="title-row">
        <div>
          <h1>Liked Songs</h1>
          <p class="muted">{spotify.likedTotal} songs</p>
        </div>
        {#if spotify.liked.length}
          <button class="pill primary" onclick={() => spotify.playTracks(spotify.liked, 0, "spotify:user:" + spotify.profile?.id + ":collection")}><Icon name="play" size={14} />Play</button>
        {/if}
      </div>
      <SpotifyTrackList
        tracks={spotify.liked}
        onPlay={(i) => spotify.playTracks(spotify.liked, i, "spotify:user:" + spotify.profile?.id + ":collection")}
        onNearEnd={() => spotify.loadMoreLiked()}
        empty="Loading your Liked Songs…" />
    {:else}
      <label class="search">
        <Icon name="search" size={16} />
        <!-- svelte-ignore a11y_autofocus -->
        <input autofocus placeholder="Search Spotify songs, artists, albums and playlists" aria-label="Search Spotify" bind:value={query} oninput={onSearchInput} />
      </label>
      {#if searchError}<p class="error">{searchError}</p>{/if}
      {#if searching && !results}<p class="muted">Searching…</p>{/if}
      {#if results}
        {#if songs.length}
          <section>
            <h2>Songs</h2>
            <div class="songs" style="height:{48 + songs.length * (app.settings.compact ? 40 : 56)}px">
              <SpotifyTrackList tracks={songs} onPlay={(i) => spotify.playTracks([songs[i]], 0)} />
            </div>
          </section>
        {/if}
        {#if results.artists?.items.length}
          <section>
            <h2>Artists</h2>
            <CardRow round cards={results.artists.items.filter(Boolean).map((a) => ({ key: a.id, title: a.name, subtitle: "Artist", coverUrl: pickImage(a.images, 300), open: () => app.go({ kind: "spArtist", id: a.id }) }))} />
          </section>
        {/if}
        {#if results.albums?.items.length}
          <section>
            <h2>Albums</h2>
            <CardRow cards={results.albums.items.filter(Boolean).map((a) => ({ key: a.id, title: a.name, subtitle: artistNames(a), coverUrl: pickImage(a.images, 300), open: () => app.go({ kind: "spAlbum", id: a.id }) }))} />
          </section>
        {/if}
        {#if results.playlists?.items.length}
          <section>
            <h2>Playlists</h2>
            <CardRow cards={results.playlists.items.filter((p) => p !== null).map((p) => ({ key: p.id, title: p.name, subtitle: p.owner.display_name ?? "", coverUrl: pickImage(p.images, 300), open: () => app.go({ kind: "spPlaylist", id: p.id }) }))} />
          </section>
        {/if}
        {#if !songs.length && !results.artists?.items.length && !results.albums?.items.length}
          <p class="muted">Nothing found for "{query}".</p>
        {/if}
      {/if}
    {/if}
  </div>
{/if}

<style>
  .pad {
    padding: 28px;
  }
  .page {
    padding: 22px 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .page.fixed {
    height: 100%;
    padding-bottom: 12px;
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
  .warn,
  .error {
    color: #ff8a8a;
    font-size: 13px;
    margin: 0;
  }
  .title-row {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
  }
  .title-row p {
    margin: 4px 0 0;
    font-size: 13px;
  }
  h1 {
    font-size: 32px;
    letter-spacing: -0.02em;
  }
  h2 {
    font-size: 20px;
    margin-bottom: 8px;
  }
  form {
    display: flex;
    gap: 8px;
  }
  .name {
    height: 36px;
    padding: 0 12px;
    border-radius: calc(18px * var(--r, 1));
    border: 1px solid var(--line);
    background: var(--bg);
    outline: none;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 560px;
    height: 44px;
    padding: 0 16px;
    border-radius: calc(22px * var(--r, 1));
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
  .songs {
    display: flex;
    flex-direction: column;
  }
</style>
