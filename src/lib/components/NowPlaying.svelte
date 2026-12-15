<script lang="ts">
  import Icon from "./Icon.svelte";
  import Cover from "./Cover.svelte";
  import LyricsPanel from "./LyricsPanel.svelte";
  import Visualizer from "./Visualizer.svelte";
  import { app, coverUrl, formatTime } from "$lib/state.svelte";
  import { player } from "$lib/player.svelte";
  import { spotify, pickImage, artistNames } from "$lib/spotify.svelte";
  import { controls } from "$lib/controls.svelte";

  const now = $derived(controls.now);
  const layout = $derived(app.settings.nowPlayingLayout);
  const lyricsOn = $derived(app.settings.showLyrics);
  function toggleVisualizer() {
    app.settings.showVisualizer = !app.settings.showVisualizer;
    app.saveSettings();
  }
  function toggleLyrics() {
    app.settings.showLyrics = !app.settings.showLyrics;
    app.saveSettings();
  }
  // Big cover: the art itself fills the screen (sharp, not blurred).
  let fullFailed = $state(false);
  const full = $derived(
    layout === "cover" && now ? (now.bigCoverUrl ?? (now.coverPath ? coverUrl(now.coverPath, 1024) : null)) : null,
  );
  $effect(() => {
    full;
    fullFailed = false;
  });
  // The background: the cover blurred (a tiny copy is enough, since the blur
  // hides detail), the accent colour, or plain, as set in Settings.
  const style = $derived(app.settings.nowPlayingBackground === "cover" && !app.settings.effects ? "accent" : app.settings.nowPlayingBackground);
  const backdrop = $derived(
    style === "cover" && now ? (now.coverUrl ?? (now.coverPath ? coverUrl(now.coverPath, 48) : null)) : null,
  );

  // What plays next: Petal's own queue, or the Spotify app's.
  const upNext = $derived(
    controls.source === "spotify"
      ? spotify.queue.slice(0, 4).map((t) => ({ key: t.uri, title: t.name, artist: artistNames(t), path: null, url: pickImage(t.album?.images, 64) }))
      : player.upNext.slice(0, 4).map((f) => ({ key: f.path, title: f.title, artist: f.artist, path: f.path, url: null })),
  );
  $effect(() => {
    // Only ask Spotify for the queue when it's shown.
    if (controls.source === "spotify" && app.settings.showNextUp) {
      spotify.playback?.item?.uri;
      spotify.loadQueue();
    }
  });
</script>

<div class="np {layout}" class:accent={style === "accent"} class:lyrics-on={lyricsOn && now}>
  {#if full && !fullFailed}
    <img class="full" src={full} alt="" aria-hidden="true" onerror={() => (fullFailed = true)} />
    <div class="fade"></div>
  {:else if backdrop}
    <img class="blur" src={backdrop} alt="" aria-hidden="true" />
  {/if}
  <div class="shade"></div>
  {#if app.settings.showVisualizer && now?.source === "local"}<Visualizer />{/if}

  <div class="inner">
    <div class="top">
      <button class="round" aria-label="Close Now Playing" onclick={() => (app.nowPlayingOpen = false)}><Icon name="chevronDown" size={20} /></button>
      <span class="kicker">Now Playing{now?.deviceName ? ` on ${now.deviceName}` : ""}</span>
      <span class="top-buttons">
      {#if now?.source === "local"}
        <button class="round" class:on={app.settings.showVisualizer} aria-label="Visualizer" aria-pressed={app.settings.showVisualizer} title={app.settings.showVisualizer ? "Hide the moving bars" : "Show moving bars that follow the music"} onclick={toggleVisualizer}><Icon name="wave" size={20} /></button>
      {/if}
      <button class="round" class:on={lyricsOn} aria-label="Lyrics" aria-pressed={lyricsOn} title={lyricsOn ? "Hide lyrics" : "Show lyrics"} onclick={toggleLyrics}><Icon name="lyrics" size={20} /></button>
      </span>
    </div>

    {#if now}
      <div class="body">
        <div class="left">
        {#if layout !== "cover" || !full || fullFailed}
          <Cover path={now.coverPath} url={now.bigCoverUrl} size={lyricsOn ? 220 : layout === "side" ? 380 : 260} radius={16} />
        {/if}
        <div class="side">
          <div class="titles">
            <div class="names">
              <h1>{now.title}</h1>
              <p>{now.artist}{now.album ? ` · ${now.album}` : ""}</p>
            </div>
            {#if now.can.like}
              <button class="round big" aria-label={now.liked ? "Remove from liked" : "Add to liked"} onclick={() => controls.toggleLike()}>
                <Icon name={now.liked ? "heartFilled" : "heart"} size={22} />
              </button>
            {/if}
          </div>

          <div class="seek">
            <input type="range" aria-label="Position in song" min="0" max={now.duration || 0} step="1" value={now.position} disabled={!now.can.seek} onchange={(e) => controls.seek(+e.currentTarget.value)} />
            <div class="times"><span>{formatTime(now.position)}</span><span>{formatTime(now.duration)}</span></div>
          </div>

          <div class="controls">
            <button class="ctl" class:on={now.shuffle} disabled={!now.can.shuffle} aria-label="Shuffle" aria-pressed={now.shuffle} onclick={() => controls.toggleShuffle()}><Icon name="shuffle" size={22} /></button>
            <button class="ctl" aria-label="Previous" onclick={() => controls.previous()}><Icon name="previous" size={28} /></button>
            <button class="playbig" aria-label={now.playing ? "Pause" : "Play"} onclick={() => controls.toggle()}><Icon name={now.playing ? "pause" : "play"} size={28} /></button>
            <button class="ctl" aria-label="Next" onclick={() => controls.next()}><Icon name="next" size={28} /></button>
            <button class="ctl" class:on={now.repeat !== "off"} disabled={!now.can.repeat} aria-label="Repeat: {now.repeat}" onclick={() => controls.cycleRepeat()}><Icon name={now.repeat === "one" ? "repeatOne" : "repeat"} size={22} /></button>
          </div>

          {#if app.settings.showNextUp && layout === "side" && !lyricsOn}
          <div class="queue">
            <span class="kicker">Next up</span>
            {#each upNext as q (q.key)}
              <div class="q">
                <Cover path={q.path} url={q.url} size={40} radius={6} />
                <div class="qt"><span class="ellipsis">{q.title}</span><small class="ellipsis">{q.artist}</small></div>
              </div>
            {:else}
              <small class="dim">Nothing else in the queue.</small>
            {/each}
          </div>
          {/if}
        </div>
        </div>
        {#if lyricsOn}<div class="lyr"><LyricsPanel /></div>{/if}
      </div>
    {:else}
      <p class="empty">Nothing is playing. Pick a song from Home, Spotify or My Files.</p>
    {/if}
  </div>
</div>

<style>
  .np {
    position: absolute;
    inset: 0;
    z-index: 20;
    overflow: hidden;
    background: #0b0c10;
    color: #fff;
  }
  .np.accent {
    background: linear-gradient(160deg, color-mix(in srgb, var(--accent) 55%, #0b0c10), #0b0c10 75%);
  }
  .blur {
    position: absolute;
    inset: -80px;
    width: calc(100% + 160px);
    height: calc(100% + 160px);
    object-fit: cover;
    filter: blur(70px) saturate(1.3);
    opacity: 0.55;
  }
  .shade {
    position: absolute;
    inset: 0;
    background: rgba(8, 8, 12, 0.45);
  }
  .inner {
    position: relative;
    height: 100%;
    padding: 22px 44px 30px;
    display: flex;
    flex-direction: column;
  }
  .top {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
  }
  .top-buttons {
    justify-self: end;
  }
  .kicker {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.8);
  }
  .round {
    width: 44px;
    height: 44px;
    border-radius: calc(22px * var(--r, 1));
    border: 0;
    background: rgba(255, 255, 255, 0.12);
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .body {
    flex: 1;
    display: flex;
    gap: 48px;
    min-height: 0;
  }
  .left {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 56px;
  }
  .top-buttons {
    display: flex;
    gap: 10px;
  }
  .top > .round:first-child {
    justify-self: start;
  }
  .round.on {
    background: #fff;
    color: #111;
  }
  /* Lyrics shown: the player sits in the left half, the lyrics fill the right. */
  .lyrics-on .left {
    flex-direction: column;
    justify-content: center;
    gap: 22px;
  }
  .lyrics-on .side {
    flex: 0 0 auto;
    width: min(460px, 100%);
    gap: 14px;
  }
  .lyrics-on h1 {
    font-size: 30px;
  }
  .lyrics-on .controls {
    justify-content: center;
  }
  .lyr {
    flex: 1;
    min-width: 0;
    padding: 8px 0;
  }
  .cover .lyr {
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.6);
  }
  /* Lyrics over a bright picture are hard to read: darken it more. */
  .cover.lyrics-on .fade {
    background: linear-gradient(to right, rgba(0, 0, 0, 0.45), rgba(0, 0, 0, 0.7));
  }
  .side {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }
  .titles {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
  }
  h1 {
    font-size: 44px;
    letter-spacing: -0.03em;
  }
  .names {
    min-width: 0;
  }
  .titles p {
    margin: 6px 0 0;
    font-size: 18px;
    color: rgba(255, 255, 255, 0.82);
  }
  .seek input {
    width: 100%;
    accent-color: #fff;
  }
  .times {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
    color: rgba(255, 255, 255, 0.8);
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 26px;
  }
  .ctl {
    width: 44px;
    height: 44px;
    border: 0;
    background: none;
    color: rgba(255, 255, 255, 0.85);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .ctl.on {
    color: var(--accent);
  }
  .playbig {
    width: 72px;
    height: 72px;
    border-radius: calc(36px * var(--r, 1));
    border: 0;
    background: #fff;
    color: #111;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .queue {
    padding: 14px 16px;
    border-radius: calc(14px * var(--r, 1));
    background: rgba(0, 0, 0, 0.28);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .q {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .qt {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .qt span {
    font-weight: 600;
  }
  .qt small,
  .dim {
    color: rgba(255, 255, 255, 0.75);
  }
  /* Centred: the cover above, everything else in a column below it. */
  .centered .left {
    flex-direction: column;
    justify-content: center;
    gap: 26px;
  }
  .centered .side {
    flex: 0 0 auto;
    width: min(560px, 100%);
    gap: 16px;
  }
  .centered .titles {
    justify-content: center;
    text-align: center;
    position: relative;
  }
  .centered .titles .big {
    position: absolute;
    right: 0;
    bottom: 0;
  }
  .centered .names {
    padding: 0 56px;
  }
  .centered h1 {
    font-size: 34px;
  }
  .centered .controls {
    justify-content: center;
  }
  .full ~ .shade {
    display: none;
  }
  /* Big cover: the art fills the screen; the details sit at the bottom over a fade. */
  .full {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .fade {
    position: absolute;
    inset: 0;
    background: linear-gradient(to bottom, rgba(0, 0, 0, 0.35), transparent 25%, transparent 45%, rgba(0, 0, 0, 0.85));
  }
  .cover .left {
    align-items: flex-end;
  }
  .cover.lyrics-on .left {
    align-items: center;
    justify-content: flex-end;
  }
  .cover .side {
    max-width: 720px;
  }
  .cover h1 {
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.5);
  }
  .empty {
    margin: auto;
    color: rgba(255, 255, 255, 0.8);
  }
</style>
