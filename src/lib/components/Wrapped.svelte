<script lang="ts">
  // Petal Wrapped: a yearly recap of your listening, one card at a time.
  // Built only from the Listening Stats kept on this PC.
  import Cover from "./Cover.svelte";
  import Icon from "./Icon.svelte";
  import { stats, formatListening } from "$lib/stats.svelte";

  let { onclose }: { onclose: () => void } = $props();

  const years = $derived(stats.years());
  let year = $state(stats.years()[0] ?? new Date().getFullYear());
  const w = $derived(stats.wrapped(year));
  const soFar = $derived(year === new Date().getFullYear());

  const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 15));
  const monthName = (i: number) => MONTHS[i].toLocaleDateString(undefined, { month: "long" });
  const monthShort = (i: number) => MONTHS[i].toLocaleDateString(undefined, { month: "narrow" });
  const plays = (n: number) => `${n} ${n === 1 ? "play" : "plays"}`;
  const minutes = (secs: number) => Math.round(secs / 60).toLocaleString();

  type Card = "intro" | "time" | "song" | "artists" | "album" | "months" | "variety" | "end";
  const cards = $derived.by(() => {
    if (w.secs < 1) return ["intro"] as Card[];
    const out: Card[] = ["intro", "time"];
    if (w.topSongs.length) out.push("song");
    if (w.topArtists.length) out.push("artists");
    if (w.topAlbums.length) out.push("album");
    out.push("months", "variety", "end");
    return out;
  });
  let at = $state(0);
  const card = $derived(cards[Math.min(at, cards.length - 1)]);

  function go(step: number) {
    at = Math.max(0, Math.min(cards.length - 1, at + step));
  }
  function pickYear(y: number) {
    year = y;
    at = 0;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Escape") onclose();
    else if (e.key === "ArrowRight" || e.key === "PageDown") go(1);
    else if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
    else return;
    e.preventDefault();
  }

  // Swiping left or right (with a finger or by dragging the mouse) moves between cards.
  let startX: number | null = null;
  function down(e: PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    startX = e.clientX;
  }
  function up(e: PointerEvent) {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
  }

  const maxMonth = $derived(Math.max(1, ...w.months));
  const topSong = $derived(w.topSongs[0]);
  const topAlbum = $derived(w.topAlbums[0]);
</script>

<svelte:window {onkeydown} />

<div class="wrapped" role="dialog" aria-modal="true" aria-label="Petal Wrapped {year}" tabindex="-1" onpointerdown={down} onpointerup={up}>
  <button class="icon-btn close" aria-label="Close Wrapped" onclick={onclose}><Icon name="close" /></button>

  {#key `${year}-${card}`}
    <section class="card" aria-live="polite">
      {#if card === "intro"}
        <p class="kicker">Petal Wrapped</p>
        <h1>Your {year} in Petal{soFar ? " so far" : ""}</h1>
        {#if w.secs < 1}
          <p class="muted">No listening in {year} yet. Play some music and come back.</p>
        {:else}
          <p class="muted">A look back at the music you played. Use the arrow keys, swipe, or press Next.</p>
        {/if}
        {#if years.length > 1}
          <div class="years" role="group" aria-label="Year">
            {#each years as y}
              <button class="pill" class:primary={y === year} aria-pressed={y === year} onclick={() => pickYear(y)}>{y}</button>
            {/each}
          </div>
        {/if}
      {:else if card === "time"}
        <p class="kicker">You listened for</p>
        <p class="huge">{minutes(w.secs)}</p>
        <h2>minutes</h2>
        <p class="muted">That's {formatListening(w.secs)}, spread over {w.activeDays} {w.activeDays === 1 ? "day" : "days"}, with {plays(w.plays)} in all.</p>
      {:else if card === "song" && topSong}
        <p class="kicker">Your top song</p>
        <div class="big-cover"><Cover path={topSong.path ?? null} url={topSong.img ?? null} size={240} radius={16} /></div>
        <h1 class="ellipsis">{topSong.name}</h1>
        <p class="muted">{topSong.sub} · {plays(topSong.plays)}</p>
        {#if w.topSongs.length > 1}
          <ol class="rest" start="2">
            {#each w.topSongs.slice(1) as s (s.key)}
              <li><span class="ellipsis">{s.name}</span><small class="muted ellipsis">{s.sub}</small></li>
            {/each}
          </ol>
        {/if}
      {:else if card === "artists"}
        <p class="kicker">Your top artists</p>
        <ol class="ranked">
          {#each w.topArtists as a, i (a.key)}
            <li class:first={i === 0}>
              <span class="num">{i + 1}</span>
              <span class="ellipsis name">{a.name}</span>
              <small class="muted">{formatListening(a.secs)}</small>
            </li>
          {/each}
        </ol>
      {:else if card === "album" && topAlbum}
        <p class="kicker">Your top album</p>
        <div class="big-cover"><Cover path={topAlbum.path ?? null} url={topAlbum.img ?? null} size={240} radius={16} /></div>
        <h1 class="ellipsis">{topAlbum.name}</h1>
        <p class="muted">{topAlbum.sub} · {formatListening(topAlbum.secs)}</p>
      {:else if card === "months"}
        <p class="kicker">Your busiest month</p>
        <h1>{w.bestMonth !== null ? monthName(w.bestMonth) : "—"}</h1>
        {#if w.bestMonth !== null}<p class="muted">{formatListening(w.months[w.bestMonth])} of music</p>{/if}
        <div class="months" role="img" aria-label="Listening time per month">
          {#each w.months as secs, i}
            <div class="month" title="{monthName(i)}: {secs >= 1 ? formatListening(secs) : 'no listening'}">
              <div class="col"><div class="fill" class:best={i === w.bestMonth} style="height:{secs >= 1 ? Math.max(3, (secs / maxMonth) * 100) : 0}%"></div></div>
              <small class="muted">{monthShort(i)}</small>
            </div>
          {/each}
        </div>
        {#if w.busiestDay}
          <p class="muted">Your biggest day was {w.busiestDay.date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}, with {formatListening(w.busiestDay.secs)}.</p>
        {/if}
      {:else if card === "variety"}
        <p class="kicker">You played</p>
        <p class="huge">{w.songCount.toLocaleString()}</p>
        <h2>different {w.songCount === 1 ? "song" : "songs"}</h2>
        <p class="muted">by {w.artistCount} {w.artistCount === 1 ? "artist" : "artists"}.</p>
      {:else if card === "end"}
        <p class="kicker">That's a wrap</p>
        <h1>Thanks for listening{soFar ? " so far" : ""}</h1>
        <p class="muted">Your Wrapped is made only from stats kept on this PC. Nothing is sent anywhere.</p>
        <button class="pill primary" onclick={() => (at = 0)}>Watch again</button>
      {/if}
    </section>
  {/key}

  <nav class="nav" aria-label="Wrapped cards">
    <button class="pill" onclick={() => go(-1)} disabled={at === 0}>Back</button>
    <div class="dots">
      {#each cards as c, i}
        <button class="dot" class:on={i === at} aria-label="Card {i + 1} of {cards.length}" aria-current={i === at} onclick={() => (at = i)}></button>
      {/each}
    </div>
    <button class="pill primary" onclick={() => go(1)} disabled={at >= cards.length - 1}>Next</button>
  </nav>
</div>

<style>
  .wrapped {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 24px;
    padding: 40px 24px 28px;
    color: var(--text);
    background:
      radial-gradient(circle at 20% 15%, color-mix(in srgb, var(--accent) 45%, transparent), transparent 55%),
      radial-gradient(circle at 85% 85%, color-mix(in srgb, var(--accent) 30%, transparent), transparent 50%),
      var(--bg);
    user-select: none;
    touch-action: pan-y;
  }
  .close {
    position: absolute;
    top: 16px;
    right: 16px;
  }
  .card {
    width: min(560px, 100%);
    min-height: 0;
    flex: 1;
    max-height: 640px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    text-align: center;
    animation: rise 0.35s ease-out;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .card {
      animation: none;
    }
  }
  .kicker {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
  }
  h1 {
    margin: 0;
    font-size: 36px;
    line-height: 1.15;
    max-width: 100%;
  }
  h2 {
    margin: 0;
    font-size: 24px;
  }
  .huge {
    margin: 0;
    font-size: 88px;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .card p.muted {
    margin: 0;
    max-width: 440px;
  }
  .years {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    margin-top: 10px;
  }
  .big-cover {
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45);
    border-radius: 16px;
    margin-bottom: 8px;
  }
  .rest {
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
    counter-reset: rest 1;
    width: min(360px, 100%);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .rest li {
    counter-increment: rest;
    display: grid;
    grid-template-columns: 24px 1fr;
    column-gap: 6px;
  }
  .rest li::before {
    content: counter(rest);
    grid-row: span 2;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .ranked {
    margin: 6px 0 0;
    padding: 0;
    list-style: none;
    width: min(420px, 100%);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .ranked li {
    display: grid;
    grid-template-columns: 36px 1fr auto;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-radius: calc(12px * var(--r, 1));
    background: color-mix(in srgb, var(--panel) 80%, transparent);
    text-align: left;
  }
  .ranked .num {
    font-size: 20px;
    font-weight: 800;
    color: var(--muted);
  }
  .ranked li.first {
    font-size: 20px;
    font-weight: 700;
  }
  .ranked li.first .num {
    color: var(--accent);
  }
  .months {
    display: grid;
    grid-template-columns: repeat(12, 1fr);
    gap: 6px;
    width: min(440px, 100%);
    height: 150px;
    margin: 10px 0;
  }
  .month {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  .col {
    flex: 1;
    width: 100%;
    display: flex;
    align-items: flex-end;
    border-bottom: 1px solid var(--line);
  }
  .fill {
    width: 100%;
    border-radius: 4px 4px 0 0;
    background: var(--accent);
    opacity: 0.45;
  }
  .fill.best {
    opacity: 1;
  }
  .nav {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .dots {
    display: flex;
    gap: 6px;
  }
  .dot {
    width: 8px;
    height: 8px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--muted);
    opacity: 0.5;
    cursor: pointer;
  }
  .dot.on {
    background: var(--accent);
    opacity: 1;
    width: 20px;
    border-radius: 4px;
  }
</style>
