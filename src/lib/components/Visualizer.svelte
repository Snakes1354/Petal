<script lang="ts">
  // Moving bars that follow the music, along the bottom of Now Playing.
  // Only draws while it can be seen and a Local File is playing, so it
  // costs nothing the rest of the time (and nothing while Resting).
  import { onMount } from "svelte";
  import { app } from "$lib/state.svelte";
  import { controls } from "$lib/controls.svelte";
  import { audioGraph } from "$lib/audiograph";

  const BARS = 56;
  let canvas = $state<HTMLCanvasElement>();
  let w = $state(800);
  const h = 120;
  const active = $derived(controls.now?.source === "local" && controls.now.playing && !app.resting);

  onMount(() => audioGraph.ensure());

  $effect(() => {
    if (!active || !canvas || !audioGraph.analyser) return;
    const analyser = audioGraph.analyser;
    const ctx = canvas.getContext("2d")!;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const rate = 44100 / 2 / analyser.frequencyBinCount;
    // Bars spread over 40 Hz to 16 kHz the way ears hear it (more room for bass).
    const edges = Array.from({ length: BARS + 1 }, (_, i) => Math.max(1, Math.round((40 * Math.pow(16000 / 40, i / BARS)) / rate)));
    const heights = new Float32Array(BARS);
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (document.hidden) return;
      analyser.getByteFrequencyData(data);
      const dpr = window.devicePixelRatio || 1;
      if (canvas!.width !== Math.round(w * dpr)) {
        canvas!.width = Math.round(w * dpr);
        canvas!.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const band = w / BARS;
      const bw = Math.max(2, band - 4);
      ctx.fillStyle = "rgba(255,255,255,0.32)";
      for (let i = 0; i < BARS; i++) {
        let peak = 0;
        for (let b = edges[i]; b <= Math.max(edges[i], edges[i + 1] - 1) && b < data.length; b++) peak = Math.max(peak, data[b]);
        // Rises fast, falls gently.
        const target = (peak / 255) * h;
        heights[i] = target > heights[i] ? target : heights[i] * 0.9 + target * 0.1;
        const bh = Math.max(2, heights[i]);
        ctx.beginPath();
        ctx.roundRect(i * band + (band - bw) / 2, h - bh, bw, bh, [3, 3, 0, 0]);
        ctx.fill();
      }
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      ctx.clearRect(0, 0, canvas!.width, canvas!.height);
    };
  });
</script>

<div class="viz" bind:clientWidth={w} aria-hidden="true">
  <canvas bind:this={canvas} style="width:{w}px;height:{h}px"></canvas>
</div>

<style>
  .viz {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 120px;
    pointer-events: none;
  }
  canvas {
    display: block;
  }
</style>
