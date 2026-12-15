<script lang="ts">
  import Icon from "./Icon.svelte";
  import CardRow, { type Card } from "./CardRow.svelte";
  import { app } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { spotify, pickImage, artistNames, playlistTotal } from "$lib/spotify.svelte";
  import { SECTION_NAMES, type HomeSectionId } from "$lib/types";

  let customizing = $state(false);

  const hour = new Date().getHours();
  const greeting = $derived.by(() => {
    const words = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const name = app.settings.greetingName.trim();
    return name ? `${words}, ${name}` : words;
  });

  const cards = $derived.by((): Record<HomeSectionId, Card[]> => {
    const recentFiles = app.filesFor(app.data.recentlyPlayed);
    const likedFiles = app.filesFor(app.data.likedFiles);
    return {
      recent: recentFiles.map((f, i) => ({
        key: f.path,
        title: f.title,
        subtitle: f.artist,
        coverPath: f.path,
        open: () => player.playList(recentFiles, i),
      })),
      albums: app.albums.map((a) => ({
        key: a.name + a.artist,
        title: a.name,
        subtitle: a.artist,
        coverPath: a.coverPath,
        open: () => app.go({ kind: "album", name: a.name, artist: a.artist }),
      })),
      artists: app.artists.map((a) => ({
        key: a.name,
        title: a.name,
        subtitle: `${a.count} song${a.count === 1 ? "" : "s"}`,
        coverPath: a.coverPath,
        open: () => app.go({ kind: "artist", name: a.name }),
      })),
      liked: likedFiles.map((f, i) => ({
        key: f.path,
        title: f.title,
        subtitle: f.artist,
        coverPath: f.path,
        open: () => player.playList(likedFiles, i),
      })),
      spRecent: spotify.recent.map((t, i) => ({
        key: t.uri,
        title: t.name,
        subtitle: artistNames(t),
        coverUrl: pickImage(t.album?.images, 300),
        open: () => spotify.playTracks(spotify.recent, i),
      })),
      spTopArtists: spotify.topArtists.map((a) => ({
        key: a.id,
        title: a.name,
        subtitle: "Artist",
        coverUrl: pickImage(a.images, 300),
        open: () => app.go({ kind: "spArtist", id: a.id }),
      })),
      spPlaylists: spotify.playlists.map((p) => ({
        key: p.id,
        title: p.name,
        subtitle: `${playlistTotal(p)} songs`,
        coverUrl: pickImage(p.images, 300),
        open: () => app.go({ kind: "spPlaylist", id: p.id }),
      })),
    };
  });

  function move(i: number, by: number) {
    const s = app.settings.homeSections;
    const j = i + by;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j], s[i]];
    app.saveSettings();
  }
  function toggle(i: number) {
    app.settings.homeSections[i].visible = !app.settings.homeSections[i].visible;
    app.saveSettings();
  }
</script>

<div class="page">
  <div class="top">
    {#if app.settings.showGreeting}<h1>{greeting}</h1>{:else}<h1 class="plain">Home</h1>{/if}
    <button class="pill" aria-expanded={customizing} onclick={() => (customizing = !customizing)}>
      <Icon name="sliders" size={15} />{customizing ? "Done" : "Customize Home"}
    </button>
  </div>

  {#if customizing}
    <div class="customize glass-pane">
      <p class="muted">Show, hide and reorder the sections of your Home page.</p>
      {#each app.settings.homeSections as s, i (s.id)}
        <div class="crow">
          <span class:muted={!s.visible}>{SECTION_NAMES[s.id]}</span>
          <div>
            <button class="icon-btn" aria-label="Move {SECTION_NAMES[s.id]} up" disabled={i === 0} onclick={() => move(i, -1)}><Icon name="up" /></button>
            <button class="icon-btn" aria-label="Move {SECTION_NAMES[s.id]} down" disabled={i === app.settings.homeSections.length - 1} onclick={() => move(i, 1)}><Icon name="down" /></button>
            <button class="icon-btn" aria-label={s.visible ? `Hide ${SECTION_NAMES[s.id]}` : `Show ${SECTION_NAMES[s.id]}`} onclick={() => toggle(i)}>
              <Icon name={s.visible ? "eye" : "eyeOff"} />
            </button>
          </div>
        </div>
      {/each}
    </div>
  {/if}

  {#if !spotify.checking && !spotify.connected && !spotify.free}
    <div class="welcome glass-pane">
      <h2>Welcome to Petal</h2>
      <p class="muted">
        Connect Spotify to see your playlists and play them here.{app.files.length === 0 && !app.scanning
          ? ` No music files were found${app.settings.musicFolder ? ` in ${app.settings.musicFolder}` : ""}; you can choose your Music Folder in Settings.`
          : ""}
      </p>
      <div class="row">
        <button class="pill primary" onclick={() => app.go({ kind: "spotify" })}>Connect Spotify</button>
        <button class="pill" onclick={() => app.go({ kind: "settings" })}>Open Settings</button>
      </div>
    </div>
  {/if}

  {#each app.settings.homeSections.filter((s) => s.visible) as s (s.id)}
    {#if cards[s.id].length > 0}
      <section>
        <div class="shead">
          <h2>{SECTION_NAMES[s.id]}</h2>
          <button class="hide" onclick={() => toggle(app.settings.homeSections.indexOf(s))}>Hide section</button>
        </div>
        <CardRow cards={cards[s.id]} round={s.id === "artists" || s.id === "spTopArtists"} limit={12} />
      </section>
    {/if}
  {/each}
</div>

<style>
  .page {
    padding: 24px 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 26px;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h1 {
    font-size: 32px;
    letter-spacing: -0.02em;
  }
  h2 {
    font-size: 20px;
  }
  .customize {
    padding: 14px 16px;
    border-radius: calc(12px * var(--r, 1));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .customize p {
    margin: 0 0 8px;
  }
  .crow {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .crow button:disabled {
    opacity: 0.3;
    cursor: default;
  }
  .welcome {
    padding: 28px;
    border-radius: calc(14px * var(--r, 1));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }
  .welcome p {
    margin: 0;
    max-width: 560px;
    line-height: 1.5;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .shead {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }
  .hide {
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
  }
  .hide:hover {
    color: var(--text);
  }
</style>
