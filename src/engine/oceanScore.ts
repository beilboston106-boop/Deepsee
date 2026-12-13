type Movement = 'title' | 'sunlit' | 'midwater' | 'abyss';

interface Score {
  chords: number[][];
  melody: (number | null)[];
  color: number;
  release: number;
}

const SCORES: Record<Movement, Score> = {
  title: {
    chords: [[45, 52, 59, 64], [45, 55, 60, 64], [41, 48, 55, 60], [43, 50, 57, 62], [45, 52, 60, 67], [48, 55, 59, 64], [41, 53, 57, 64], [43, 52, 57, 62]],
    melody: [76, null, 72, 74, 79, null, 76, 74],
    color: 0.28,
    release: 3.3,
  },
  sunlit: {
    chords: [[48, 55, 62, 64], [50, 57, 64, 69], [53, 60, 64, 67], [55, 62, 69, 71], [52, 59, 62, 67], [45, 52, 59, 64], [53, 60, 67, 69], [55, 62, 65, 69]],
    melody: [79, 81, 84, null, 76, 79, 81, 77],
    color: 0.65,
    release: 2.7,
  },
  midwater: {
    chords: [[45, 52, 59, 62], [43, 50, 57, 62], [40, 47, 55, 62], [45, 52, 57, 64], [41, 48, 57, 64], [40, 52, 55, 59], [43, 50, 57, 60], [45, 52, 55, 59]],
    melody: [71, null, 67, 69, null, 71, null, 67],
    color: 0.24,
    release: 4.2,
  },
  abyss: {
    chords: [[33, 45, 52, 55], [33, 47, 52, 57], [36, 48, 55, 59], [35, 47, 50, 57], [33, 45, 55, 62], [38, 50, 57, 60], [36, 48, 52, 59], [35, 47, 52, 57]],
    melody: [null, 64, null, null, 67, null, 64, null],
    color: 0.12,
    release: 5.2,
  },
};

const BAR_SECONDS = 8;
const MOVEMENTS = ['title', 'sunlit', 'midwater', 'abyss'] as const;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class OceanScore {
  private readonly buses;
  private nextBar: number;
  private barIndex = 0;
  private weights?: number[];
  private timer: ReturnType<typeof setInterval>;

  constructor(private context: AudioContext, output: AudioNode) {
    this.buses = Object.fromEntries(MOVEMENTS.map((movement) => {
      const bus = context.createGain();
      bus.gain.value = 0;
      bus.connect(output);
      return [movement, bus];
    })) as Record<Movement, GainNode>;
    this.nextBar = context.currentTime + 0.06;
    this.timer = setInterval(() => this.schedule(), 200);
    this.schedule();
  }

  update(depth: number, title: boolean) {
    const smoothstep = (start: number, end: number) => {
      const t = Math.min(1, Math.max(0, (depth - start) / (end - start)));
      return t * t * (3 - 2 * t);
    };
    const mid = smoothstep(90, 310);
    const deep = smoothstep(680, 1250);
    const weights = title ? [1, 0, 0, 0] : [0, 1 - mid, mid * (1 - deep), deep];
    const now = this.context.currentTime;
    MOVEMENTS.forEach((movement, i) => {
      const gain = this.buses[movement].gain;
      if (!this.weights || Math.abs(this.weights[i] - weights[i]) > 0.008) {
        gain.setTargetAtTime(Math.sqrt(weights[i]), now, this.weights ? 2.4 : 0.4);
      } else {
        weights[i] = this.weights[i];
      }
    });
    this.weights = weights;
  }

  private schedule() {
    if (this.context.state !== 'running') return;
    const now = this.context.currentTime;
    if (this.nextBar < now - 0.4) this.nextBar = now + 0.06;
    if (this.nextBar > now + 0.35) return;

    const index = this.barIndex++;
    const start = Math.max(now + 0.02, this.nextBar);
    MOVEMENTS.forEach((movement) => {
      const score = SCORES[movement];
      const bar = index % score.chords.length;
      score.chords[bar].forEach((note, voice) => {
        const pan = [0, -0.37, 0.41, -0.16][voice];
        const at = start + voice * 0.21;
        this.note(this.buses[movement], note, at, voice === 0 ? 0.082 : 0.047, 2 + voice * 0.33, 6.5, score.release, pan, score.color);
      });
      const melody = score.melody[bar];
      if (melody !== null) {
        const at = start + (bar % 2 === 0 ? 3.1 : 4.8);
        this.note(this.buses[movement], melody, at, 0.028, 0.33, 1.1, 3.6, bar % 2 ? -0.58 : 0.54, score.color * 0.47);
        if (movement === 'sunlit' || movement === 'title') {
          this.note(this.buses[movement], melody - 12, at + 1.15, 0.013, 0.6, 1.4, 3.5, bar % 2 ? 0.49 : -0.46, 0.35);
        }
      }
    });
    this.nextBar = start + BAR_SECONDS;
  }

  private note(bus: GainNode, pitch: number, at: number, volume: number, attack: number, hold: number, release: number, pan: number, color: number) {
    const ctx = this.context;
    const fundamental = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const overtones = ctx.createGain();
    const envelope = ctx.createGain();
    const stereo = ctx.createStereoPanner();
    fundamental.frequency.value = hz(pitch);
    harmonic.frequency.value = hz(pitch) * 2;
    harmonic.detune.value = pan * 6;
    overtones.gain.value = color;
    stereo.pan.value = pan;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(volume, at + attack);
    envelope.gain.linearRampToValueAtTime(volume * 0.62, at + attack + hold);
    const end = at + attack + hold + release;
    envelope.gain.linearRampToValueAtTime(0, end);
    fundamental.connect(envelope);
    harmonic.connect(overtones).connect(envelope);
    envelope.connect(stereo).connect(bus);
    fundamental.onended = () => {
      fundamental.disconnect();
      harmonic.disconnect();
      overtones.disconnect();
      envelope.disconnect();
      stereo.disconnect();
    };
    fundamental.start(at);
    harmonic.start(at);
    fundamental.stop(end);
    harmonic.stop(end);
  }

  dispose() {
    clearInterval(this.timer);
    Object.values(this.buses).forEach((bus) => bus.disconnect());
  }
}
