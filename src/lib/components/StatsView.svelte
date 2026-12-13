<script lang="ts">
  import Cover from "./Cover.svelte";
  import Wrapped from "./Wrapped.svelte";
  import { stats, formatListening, type Range, type Ranked } from "$lib/stats.svelte";

  const RANGES: { id: Range; name: string }[] = [
    { id: "week", name: "Last 7 days" },
    { id: "month", name: "Last 30 days" },
    { id: "all", name: "All time" },
  ];
  let range = $state<Range>("week");
  let showWrapped = $state(false);
  const wrapYear = $derived(stats.years()[0]);
  const s = $derived(stats.summary(range));
  const empty = $derived(s.secs < 1);

  // ---- The chart: listening time per day (or month), one bar each ----
  const H = 200;
  const PAD = { top: 12, right: 8, bottom: 26, left: 44 };
  let width = $state(600);
  let showTable = $state(false);
  let hover = $state<number | null>(null);

  /** A tidy top for the axis, in minutes, with 3 or 4 lines under it. */
  const scale = $derived.by(() => {
    const maxMin = Math.max(1, ...s.bars.map((b) => b.secs / 60));
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 600, 1200, 2400, 6000].find((st) => maxMin / st <= 4) ?? 12000;
    const top = Math.ceil(maxMin / step) * step;
    const ticks: number[] = [];
    for (let v = 0; v <= top; v += step) ticks.push(v);
    return { top, ticks };
  });
  const plotW = $derived(Math.max(100, width - PAD.left - PAD.right));
  const plotH = H - PAD.top - PAD.bottom;
  const band = $derived(plotW / Math.max(1, s.bars.length));
  // Thin bars with at least 2px of space between them.
  const barW = $derived(Math.max(2, Math.min(band - 2, band * 0.62, 40)));
  const y = (min: number) => PAD.top + plotH - (min / scale.top) * plotH;
  const tickLabel = (min: number) => (min === 0 ? "0" : min < 60 ? `${min}m` : min % 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min / 60}h`);
  // Only some labels under the bars when there are many, so they don't crowd.
  const labelEvery = $derived(s.bars.length <= 12 ? 1 : Math.ceil(s.bars.length / 10));

  /** A bar with rounded top corners, standing on the baseline. */
  function barPath(x: number, w: number, top: number, bottom: number) {
    const r = Math.min(4, w / 2, bottom - top);
    return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`;
  }

  function confirmClear() {
    if (confirm("Clear all listening stats? This can't be undone.")) stats.clear();
  }
  const playsText = (n: number) => `${n} ${n === 1 ? "play" : "plays"}`;
</script>

{#snippet list(title: string, items: Ranked[], showPlays: boolean)}
  <section class="card">
    <h2>{title}</h2>
    {#each items as item, i (item.key)}
      <div class="item">
        <span class="rank">{i + 1}</span>
        <Cover path={item.path ?? null} url={item.img ?? null} size={40} radius={6} />
        <div class="names">
          <span class="ellipsis name">{item.name}</span>
          {#if item.sub}<small class="ellipsis muted">{item.sub}</small>{/if}
        </div>
        <small class="muted value">{showPlays ? `${playsText(item.plays)} · ` : ""}{formatListening(item.secs)}</small>
      </div>
    {:else}
      <p class="muted small">Nothing yet.</p>
    {/each}
  </section>
{/snippet}

<div class="page">
  <div class="head">
    <h1>Stats</h1>
    {#if wrapYear}
      <button class="pill primary wrap-btn" onclick={() => (showWrapped = true)}>Your {wrapYear} in Petal</button>
    {/if}
    <div class="ranges" role="group" aria-label="Time range">
      {#each RANGES as r}
        <button class="pill" class:primary={range === r.id} aria-pressed={range === r.id} onclick={() => (range = r.id)}>{r.name}</button>
      {/each}
    </div>
  </div>

  {#if empty}
    <div class="empty card">
      <p><strong>No listening {range === "all" || !Object.keys(stats.file.days).length ? "yet" : "in this time"}.</strong></p>
      <p class="muted">Play some music, from My Files or Spotify, and your stats show up here. A song counts as played after 30 seconds. Stats are kept only on this PC.</p>
    </div>
  {:else}
    <div class="tiles">
      <div class="tile"><small class="muted">Listening time</small><strong>{formatListening(s.secs)}</strong></div>
      <div class="tile"><small class="muted">Plays</small><strong>{s.plays}</strong></div>
      <div class="tile"><small class="muted">Different songs</small><strong>{s.songCount}</strong></div>
      <div class="tile"><small class="muted">Top artist</small><strong class="ellipsis">{s.topArtists[0]?.name ?? "—"}</strong></div>
    </div>

    <section class="card">
      <div class="chart-head">
        <h2>Listening time per {range === "all" ? "month" : "day"}</h2>
        <button class="link" onclick={() => (showTable = !showTable)}>{showTable ? "Show as chart" : "Show as table"}</button>
      </div>
      {#if showTable}
        <table>
          <thead><tr><th>{range === "all" ? "Month" : "Day"}</th><th>Listening time</th></tr></thead>
          <tbody>
            {#each [...s.bars].reverse() as b}
              <tr><td>{b.long}</td><td>{b.secs >= 1 ? formatListening(b.secs) : "—"}</td></tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <div class="chart" bind:clientWidth={width}>
          <svg width={width} height={H} role="img" aria-label="Listening time per {range === 'all' ? 'month' : 'day'}">
            {#each scale.ticks as t}
              <line class="grid" class:base={t === 0} x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} />
              <text class="axis" x={PAD.left - 8} y={y(t) + 4} text-anchor="end">{tickLabel(t)}</text>
            {/each}
            {#each s.bars as b, i}
              {@const x = PAD.left + i * band + (band - barW) / 2}
              {#if b.secs >= 1}
                <path class="bar" class:dim={hover !== null && hover !== i} d={barPath(x, barW, Math.min(y(b.secs / 60), PAD.top + plotH - 2), PAD.top + plotH)} />
              {/if}
              {#if i % labelEvery === 0 || i === s.bars.length - 1}
                <text class="axis" x={PAD.left + i * band + band / 2} y={H - 8} text-anchor="middle">{b.label}</text>
              {/if}
              <!-- The hover area is the whole column, bigger than the bar. -->
              <rect
                class="hit"
                role="button"
                tabindex="0"
                aria-label="{b.long}: {b.secs >= 1 ? formatListening(b.secs) : 'no listening'}"
                x={PAD.left + i * band}
                y={PAD.top}
                width={band}
                height={plotH}
                onmouseenter={() => (hover = i)}
                onmouseleave={() => (hover = null)}
                onfocus={() => (hover = i)}
                onblur={() => (hover = null)} />
            {/each}
          </svg>
          {#if hover !== null && s.bars[hover]}
            {@const b = s.bars[hover]}
            {@const left = PAD.left + hover * band + band / 2}
            <!-- Near the edges the tip opens inwards, so it stays inside the chart. -->
            <div class="tip" class:start={left < 110} class:end={left > width - 110} style="left:{left}px;top:{Math.max(0, y(b.secs / 60) - 52)}px">
              <small>{b.long}</small>
              <strong>{b.secs >= 1 ? formatListening(b.secs) : "No listening"}</strong>
            </div>
          {/if}
        </div>
      {/if}
    </section>

    <div class="lists">
      {@render list("Top songs", s.topSongs, true)}
      <div class="col">
        {@render list("Top artists", s.topArtists, false)}
        {@render list("Top albums", s.topAlbums, false)}
      </div>
    </div>
  {/if}

  {#if showWrapped}<Wrapped onclose={() => (showWrapped = false)} />{/if}

  <p class="muted small foot">
    Counts music played through Petal, from My Files and Spotify. Kept only on this PC.
    <button class="link" onclick={confirmClear}>Clear listening stats</button>
  </p>
</div>

<style>
  .page {
    padding: 22px 28px 28px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }
  .wrap-btn {
    margin-right: auto;
  }
  .ranges {
    display: flex;
    gap: 8px;
  }
  .card {
    padding: 16px 18px;
    border-radius: calc(14px * var(--r, 1));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  h2 {
    font-size: 16px;
    margin: 0 0 4px;
  }
  .empty {
    max-width: 560px;
    gap: 6px;
  }
  .empty p {
    margin: 0;
    line-height: 1.5;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }
  .tile {
    padding: 14px 16px;
    border-radius: calc(14px * var(--r, 1));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .tile strong {
    font-size: 24px;
    letter-spacing: -0.02em;
  }
  .chart-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }
  .chart {
    position: relative;
    width: 100%;
  }
  svg {
    display: block;
    overflow: visible;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .grid.base {
    stroke: var(--muted);
    opacity: 0.5;
  }
  .axis {
    fill: var(--muted);
    font-size: 11px;
  }
  .bar {
    fill: var(--accent);
    transition: opacity 0.15s;
  }
  .bar.dim {
    opacity: 0.45;
  }
  .hit {
    fill: transparent;
    outline: none;
    cursor: default;
  }
  .tip {
    position: absolute;
    transform: translateX(-50%);
    pointer-events: none;
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--text);
    color: var(--bg);
    display: flex;
    flex-direction: column;
    white-space: nowrap;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
  }
  .tip.start {
    transform: translateX(-12px);
  }
  .tip.end {
    transform: translateX(calc(-100% + 12px));
  }
  .tip small {
    opacity: 0.8;
  }
  table {
    border-collapse: collapse;
    font-size: 13px;
    max-height: 260px;
  }
  th,
  td {
    text-align: left;
    padding: 5px 16px 5px 0;
    border-bottom: 1px solid var(--line);
  }
  th {
    color: var(--muted);
    font-weight: 600;
  }
  .lists {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    gap: 12px;
    align-items: start;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
  }
  .rank {
    width: 18px;
    text-align: right;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .names {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .name {
    font-weight: 600;
  }
  .value {
    white-space: nowrap;
  }
  .small {
    font-size: 13px;
    margin: 0;
  }
  .foot {
    margin-top: 4px;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    font: inherit;
    cursor: pointer;
  }
  @media (max-width: 900px) {
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .lists {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
