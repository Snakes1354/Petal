// The sound path for Local Files when the Equalizer or Visualizer is used:
//   <audio> elements → preamp → 5 tone controls → analyser → speakers.
// It is only built the first time one of them is turned on, so with both
// off the sound goes straight from the <audio> element to the speakers and
// costs nothing extra. Spotify plays in the Spotify app, so it isn't here.

/** The middle of each band, in Hz: deep bass, bass, middle, presence, treble. */
export const EQ_BANDS = [60, 230, 910, 3600, 14000] as const;
export const EQ_BAND_NAMES = ["60 Hz", "230 Hz", "910 Hz", "3.6 kHz", "14 kHz"];
export const EQ_MAX_DB = 12;

export const EQ_PRESETS: Record<string, { name: string; gains: number[] }> = {
  flat: { name: "Flat", gains: [0, 0, 0, 0, 0] },
  bass: { name: "Bass boost", gains: [6, 4, 0, 0, 0] },
  vocal: { name: "Vocal", gains: [-2, -1, 3, 3, 1] },
  rock: { name: "Rock", gains: [4, 2, -1, 2, 4] },
  pop: { name: "Pop", gains: [-1, 2, 4, 2, -1] },
  treble: { name: "Treble boost", gains: [0, 0, 0, 3, 6] },
  night: { name: "Late night", gains: [-4, -1, 1, 0, -3] },
};

class AudioGraph {
  private ctx: AudioContext | null = null;
  private pre: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  analyser: AnalyserNode | null = null;
  private elements: HTMLMediaElement[] = [];
  private connected = new WeakSet<HTMLMediaElement>();
  private gains = [0, 0, 0, 0, 0];
  private on = false;

  /** The player hands over its <audio> elements once, at the start. */
  register(el: HTMLMediaElement) {
    // Needed so the sound can be shaped: Petal's own files allow it.
    el.crossOrigin = "anonymous";
    this.elements.push(el);
    el.addEventListener("play", () => this.ctx?.state === "suspended" && this.ctx.resume());
    if (this.ctx) this.connect(el);
  }

  get built() {
    return !!this.ctx;
  }

  /** Builds the sound path (once). */
  ensure() {
    if (this.ctx) return;
    const ctx = new AudioContext({ latencyHint: "playback" });
    this.ctx = ctx;
    this.pre = ctx.createGain();
    this.filters = EQ_BANDS.map((f, i) => {
      const b = ctx.createBiquadFilter();
      // The lowest and highest bands lift or cut everything beyond them;
      // the others work around their own frequency.
      b.type = i === 0 ? "lowshelf" : i === EQ_BANDS.length - 1 ? "highshelf" : "peaking";
      b.frequency.value = f;
      b.Q.value = 1;
      return b;
    });
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.75;
    let node: AudioNode = this.pre;
    for (const f of this.filters) {
      node.connect(f);
      node = f;
    }
    node.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    for (const el of this.elements) this.connect(el);
    this.apply();
  }

  private connect(el: HTMLMediaElement) {
    if (!this.ctx || !this.pre || this.connected.has(el)) return;
    this.ctx.createMediaElementSource(el).connect(this.pre);
    this.connected.add(el);
  }

  /** Sets the Equalizer. Off (or all at 0) leaves the sound untouched. */
  setEq(on: boolean, gains: number[]) {
    this.on = on;
    this.gains = gains;
    if (on) this.ensure();
    this.apply();
  }

  private apply() {
    if (!this.ctx || !this.pre) return;
    const g = this.on ? this.gains : [0, 0, 0, 0, 0];
    const t = this.ctx.currentTime;
    this.filters.forEach((f, i) => f.gain.setTargetAtTime(g[i] ?? 0, t, 0.05));
    // Turning bands up can make loud songs crackle (clip), so the whole
    // sound is turned down a little to make room.
    const boost = Math.max(0, ...g);
    this.pre.gain.setTargetAtTime(Math.pow(10, (-0.75 * boost) / 20), t, 0.05);
  }
}

export const audioGraph = new AudioGraph();
