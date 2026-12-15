<script lang="ts">
  import { onMount } from "svelte";
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { app } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { applyShortcuts, listenToSystem } from "$lib/system";
  import { startDiscordStatus } from "$lib/discord.svelte";
  import { stats } from "$lib/stats.svelte";
  import { applyLook } from "$lib/look";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import TitleBar from "$lib/components/TitleBar.svelte";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import PlayerBar from "$lib/components/PlayerBar.svelte";
  import HomeView from "$lib/components/HomeView.svelte";
  import FilesView from "$lib/components/FilesView.svelte";
  import CollectionView from "$lib/components/CollectionView.svelte";
  import SmartView from "$lib/components/SmartView.svelte";
  import SmartEditor from "$lib/components/SmartEditor.svelte";
  import SpotifyView from "$lib/components/SpotifyView.svelte";
  import QueueView from "$lib/components/QueueView.svelte";
  import StatsView from "$lib/components/StatsView.svelte";
  import SettingsView from "$lib/components/SettingsView.svelte";
  import NowPlaying from "$lib/components/NowPlaying.svelte";
  import EditDetails from "$lib/components/EditDetails.svelte";
  import MiniPlayer from "$lib/components/MiniPlayer.svelte";
  import SpotifyPage from "$lib/components/SpotifyPage.svelte";
  import { spotify } from "$lib/spotify.svelte";
  import { updates } from "$lib/updates.svelte";
  import "$lib/controls.svelte";
  import { audioGraph } from "$lib/audiograph";

  onMount(async () => {
    await listenToSystem();
    const session = await app.load();
    player.restore(session);
    startDiscordStatus();
    stats.load().then(() => stats.start());
    spotify.init();
    updates.checkSoon();
    await applyShortcuts();
    window.addEventListener("beforeunload", () => player.saveSession());
  });

  // Auto-refresh: Rust watches the Music Folder while it's turned on.
  $effect(() => {
    if (!app.ready) return;
    invoke("watch_music_folder", { folder: app.settings.watchFolder ? app.settings.musicFolder : null }).catch(() => {});
  });

  // The Equalizer follows Settings (the sound path is only built once it's turned on).
  $effect(() => {
    if (!app.ready) return;
    const gains = [...app.settings.eqGains];
    if (app.settings.eqOn || audioGraph.built) audioGraph.setEq(app.settings.eqOn, gains);
  });

  // Playback speed follows Settings.
  $effect(() => player.setSpeed(app.settings.speed));

  // The look goes on the page as colour and size names every part uses.
  $effect(() => applyLook(app.settings));
  $effect(() => {
    const zoom = app.settings.scale;
    getCurrentWebview().setZoom(zoom).catch(() => {});
  });
  $effect(() => {
    document.documentElement.classList.toggle("resting", app.resting);
  });
  // Remember which page was open.
  $effect(() => {
    app.view;
    if (app.ready) player.saveSession();
  });

  // Pages whose song list scrolls by itself (the page around it stays put).
  const fixedViews = ["files", "artist", "album", "playlist", "smart", "spPlaylist", "spAlbum", "queue"];

  const background = $derived(
    app.settings.backgroundImage ? `url("${convertFileSrc(app.settings.backgroundImage)}")` : "none",
  );
</script>

{#if app.mini}
  <MiniPlayer />
{:else}
  <div class="app" class:sidebar-right={app.settings.sidebarSide === "right"} class:bar-top={app.settings.playerBarAt === "top"}>
    <!-- Behind everything: the theme colour, the background picture, or
         (in Glass mode) a soft wash of the glass and accent colours. -->
    <div class="backdrop" class:mesh={app.settings.glass && !app.settings.backgroundImage} aria-hidden="true">
      {#if app.settings.backgroundImage}
        <div
          class="bg-pic"
          style="--bg-image:{background};--bg-blur:{app.settings.effects ? app.settings.backgroundBlur : 0}px;--bg-dim:{app.settings.backgroundDim}">
        </div>
      {/if}
    </div>
    <TitleBar />
    <div class="middle">
      <Sidebar />
      <main>
        <div class="scroll" class:fixed={fixedViews.includes(app.view.kind) || (app.view.kind === "spotify" && app.view.tab === "liked")}>
          {#if !app.ready}
            <p class="muted loading">Loading…</p>
          {:else if app.view.kind === "home"}
            <HomeView />
          {:else if app.view.kind === "spotify"}
            <SpotifyView tab={app.view.tab ?? "playlists"} />
          {:else if (app.view.kind === "spPlaylist" || app.view.kind === "spAlbum" || app.view.kind === "spArtist") && spotify.free}
            <SpotifyView tab="playlists" />
          {:else if app.view.kind === "spPlaylist" || app.view.kind === "spAlbum" || app.view.kind === "spArtist"}
            {#key app.view}
              <SpotifyPage view={app.view} />
            {/key}
          {:else if app.view.kind === "files"}
            <FilesView list={app.view.list} />
          {:else if app.view.kind === "settings"}
            <SettingsView />
          {:else if app.view.kind === "queue"}
            <QueueView />
          {:else if app.view.kind === "stats"}
            <StatsView />
          {:else if app.view.kind === "smart"}
            {#key app.view.id}
              <SmartView id={app.view.id} />
            {/key}
          {:else}
            {#key app.view}
              <CollectionView view={app.view} />
            {/key}
          {/if}
        </div>
        {#if app.nowPlayingOpen}
          <NowPlaying />
        {/if}
        {#if app.toast}<div class="toast" role="status">{app.toast}</div>{/if}
        {#if app.smartEditor}
          <SmartEditor id={app.smartEditor.id} onclose={() => (app.smartEditor = null)} />
        {/if}
        {#if app.editingPath}
          {#key app.editingPath}
            <EditDetails path={app.editingPath} onclose={() => (app.editingPath = null)} />
          {/key}
        {/if}
      </main>
    </div>
    <PlayerBar />
  </div>
{/if}

<style>
  .app {
    position: relative;
    height: 100vh;
    display: flex;
    flex-direction: column;
  }
  .backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    background: var(--bg);
  }
  .backdrop.mesh {
    background: var(--glass-mesh);
  }
  /* Everything else draws above the backdrop. */
  .app > :global(header),
  .app > .middle,
  .app > :global(footer) {
    position: relative;
  }
  .middle {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  /* Settings → Layout: sidebar on the right, player bar at the top. */
  .sidebar-right .middle {
    flex-direction: row-reverse;
  }
  .bar-top > :global(footer) {
    order: 1;
  }
  .bar-top > .middle {
    order: 2;
  }
  main {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  /* The background picture, blurred and dimmed as set in Settings. */
  .bg-pic {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .bg-pic::before {
    content: "";
    position: absolute;
    inset: calc(var(--bg-blur) * -2);
    background: var(--bg-image) center / cover no-repeat;
    filter: blur(var(--bg-blur));
  }
  .bg-pic::after {
    content: "";
    position: absolute;
    inset: 0;
    background: #000;
    opacity: var(--bg-dim);
  }
  :global([data-theme="light"]) .bg-pic::after {
    background: #fff;
  }
  main {
    overflow: hidden;
  }
  .scroll {
    position: relative;
    height: 100%;
    overflow-y: auto;
  }
  .scroll.fixed {
    overflow: hidden;
  }
  .loading {
    padding: 28px;
  }
  .toast {
    position: fixed;
    bottom: 104px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 90;
    max-width: min(560px, calc(100vw - 40px));
    padding: 10px 16px;
    border-radius: calc(10px * var(--r, 1));
    background: var(--text);
    color: var(--bg);
    font-weight: 600;
    font-size: 13px;
    box-shadow: 0 10px 30px var(--shadow);
  }
  :global(.bar-top) .toast {
    bottom: 24px;
  }
</style>
