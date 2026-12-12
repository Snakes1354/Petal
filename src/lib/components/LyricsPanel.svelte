<script lang="ts">
  import { controls } from "$lib/controls.svelte";
  import { currentLine, lyricsFor, type Lyrics } from "$lib/lyrics";

  const now = $derived(controls.now);
  const path = $derived(now?.source === "local" ? now.coverPath : null);

  let lyrics = $state.raw<Lyrics | null>(null);
  let loading = $state(false);
  $effect(() => {
    const p = path;
    lyrics = null;
    if (!p) return;
    loading = true;
    let stale = false;
    lyricsFor(p).then((l) => {
      if (stale) return;
      lyrics = l;
      loading = false;
    });
    return () => (stale = true);
  });

  // The song's place is only updated once a second, so in between it is
  // worked out from the clock, and lines light up on time.
  let clock = $state(0);
  let lastPos = 0;
  let lastAt = 0;
  $effect(() => {
    if (!lyrics?.synced || !now?.playing) return;
    const t = setInterval(() => (clock = Date.now()), 200);
    return () => clearInterval(t);
  });
  const secs = $derived.by(() => {
    const pos = now?.position ?? 0;
    if (pos !== lastPos) {
      lastPos = pos;
      lastAt = Date.now();
    }
    clock;
    return now?.playing ? pos + Math.min(1.2, (Date.now() - lastAt) / 1000) : pos;
  });
  const active = $derived(lyrics ? currentLine(lyrics, secs + 0.15) : -1);

  // Keeps the line being sung in the middle, unless you scrolled in the last few seconds.
  let box = $state<HTMLDivElement>();
  let userScrolledAt = 0;
  let autoScrolling = false;
  $effect(() => {
    const i = active;
    if (!box || i < 0 || Date.now() - userScrolledAt < 4000) return;
    const el = box.querySelector<HTMLElement>(`[data-i="${i}"]`);
    if (!el) return;
    autoScrolling = true;
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: "smooth" });
    setTimeout(() => (autoScrolling = false), 600);
  });
</script>

<div class="lyrics" bind:this={box} onwheel={() => (userScrolledAt = Date.now())} onscroll={() => !autoScrolling && (userScrolledAt = Date.now())}>
  {#if now?.source === "spotify"}
    <p class="note">Lyrics show for songs in My Files. Spotify doesn't let other apps show its lyrics, so for Spotify songs use the lyrics in the Spotify app.</p>
  {:else if loading}
    <p class="note">Looking for lyrics…</p>
  {:else if !lyrics}
    <p class="note">
      No lyrics for this song.<br />
      <small>To add some, put a lyrics file with the same name next to the song (for example "My Song.lrc" next to "My Song.mp3"), or add lyrics to the song's details in a tag editor.</small>
    </p>
  {:else if lyrics.synced}
    <div class="pad"></div>
    {#each lyrics.lines as line, i (i)}
      <button class="line" data-i={i} class:on={i === active} class:past={i < active} title="Play from here" onclick={() => controls.seek(line.time ?? 0)}>
        {line.text || "♪"}
      </button>
    {/each}
    <div class="pad"></div>
  {:else}
    <div class="plain">
      {#each lyrics.lines as line, i (i)}<p>{line.text || " "}</p>{/each}
    </div>
  {/if}
</div>

<style>
  .lyrics {
    height: 100%;
    overflow-y: auto;
    padding: 0 8px;
    scrollbar-width: thin;
    -webkit-mask-image: linear-gradient(to bottom, transparent, #000 12%, #000 88%, transparent);
    mask-image: linear-gradient(to bottom, transparent, #000 12%, #000 88%, transparent);
  }
  .pad {
    height: 40%;
  }
  .line {
    display: block;
    width: 100%;
    text-align: left;
    padding: 6px 0;
    border: 0;
    background: none;
    font: inherit;
    font-size: 24px;
    font-weight: 700;
    line-height: 1.3;
    color: rgba(255, 255, 255, 0.45);
    cursor: pointer;
    transition: color 0.25s;
  }
  .line.past {
    color: rgba(255, 255, 255, 0.6);
  }
  .line.on {
    color: #fff;
  }
  .line:hover {
    color: rgba(255, 255, 255, 0.85);
  }
  .plain {
    padding: 40px 0;
  }
  .plain p {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    line-height: 1.55;
    color: rgba(255, 255, 255, 0.9);
    white-space: pre-wrap;
  }
  .note {
    margin-top: 30%;
    font-size: 18px;
    color: rgba(255, 255, 255, 0.85);
    line-height: 1.5;
  }
  .note small {
    font-size: 14px;
    color: rgba(255, 255, 255, 0.7);
  }
</style>
