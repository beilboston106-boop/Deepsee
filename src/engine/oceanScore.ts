type Movement = 'title' | 'sunlit' | 'midwater' | 'abyss';

interface Score {
  chords: number[][];
  melody: (number | null)[];
  brightness: number;
  piano: [decay: number, strike: number];
}

const SCORES: Record<Movement, Score> = {
  title: {
    chords: [[45, 52, 59, 64], [45, 55, 60, 64], [41, 48, 55, 60], [43, 50, 57, 62], [45, 52, 60, 67], [48, 55, 59, 64], [41, 53, 57, 64], [43, 52, 57, 62]],
    melody: [76, null, 72, 74, 79, null, 76, 74],
    brightness: 0.42,
    piano: [3.3, 0.72],
  },
  sunlit: {
    chords: [[48, 55, 62, 64], [50, 57, 64, 69], [53, 60, 64, 67], [55, 62, 69, 71], [52, 59, 62, 67], [45, 52, 59, 64], [53, 60, 67, 69], [55, 62, 65, 69]],
    melody: [79, 81, 84, null, 76, 79, 81, 77],
    brightness: 0.76,
    piano: [2.8, 1],
  },
  midwater: {
    chords: [[45, 52, 59, 62], [43, 50, 57, 62], [40, 47, 55, 62], [45, 52, 57, 64], [41, 48, 57, 64], [40, 52, 55, 59], [43, 50, 57, 60], [45, 52, 55, 59]],
    melody: [71, null, 67, 69, null, 71, null, 67],
    brightness: 0.27,
    piano: [4.2, 0.62],
  },
  abyss: {
    chords: [[33, 45, 52, 55], [33, 47, 52, 57], [36, 48, 55, 59], [35, 47, 50, 57], [33, 45, 55, 62], [38, 50, 57, 60], [36, 48, 52, 59], [35, 47, 52, 57]],
    melody: [null, 64, null, null, 67, null, 64, null],
    brightness: 0.12,
    piano: [5.2, 0.48],
  },
};

const BAR_SECONDS = 8;
const MOVEMENTS = ['title', 'sunlit', 'midwater', 'abyss'] as const;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const PAN = [0, -0.44, 0.41, -0.18];
// The upper string partials are bowed in counterphase. Each register has its own tone color.
const STRING_PARTIALS = [0, 1, 0.39, -0.34, 0.26, -0.2, 0.15, -0.11, 0.08, -0.07, 0.05];
// Stiff strings ring slightly sharp above the fundamental, and the strike dies away first.
const PIANO_PARTIALS = [
  { ratio: 1, gain: 1, decay: 1 },
  { ratio: 2.002, gain: 0.39, decay: 0.71 },
  { ratio: 3.014, gain: 0.21, decay: 0.49 },
  { ratio: 4.042, gain: 0.11, decay: 0.26 },
  { ratio: 6.078, gain: 0.07, decay: 0.12 },
];

export class OceanScore {
  private readonly buses;
  private readonly stringWaves: Record<Movement, PeriodicWave>;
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
    this.stringWaves = Object.fromEntries(MOVEMENTS.map((movement) => {
      const brightness = SCORES[movement].brightness;
      const partials = Float32Array.from(STRING_PARTIALS, (amp, i) => amp * Math.exp(-i * (0.63 - brightness * 0.56)));
      return [movement, context.createPeriodicWave(new Float32Array(partials.length), partials)];
    })) as Record<Movement, PeriodicWave>;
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
      const chord = score.chords[bar];
      chord.forEach((note, voice) => this.bow(movement, note, start + voice * 0.23, voice));
      const melody = score.melody[bar];
      const pan = bar % 2 ? -0.54 : 0.48;
      if (melody !== null) {
        const at = start + (bar % 2 === 0 ? 2.75 : 4.3);
        this.piano(movement, melody, at, 0.079, pan);
        if (movement === 'sunlit' || movement === 'title') {
          this.piano(movement, chord[bar % 2 + 1] + 12, at + 0.82, 0.037, -pan * 0.76);
        }
      }
      if (bar % 2 === 0 && movement !== 'abyss') {
        const bass = chord[0] >= 43 ? chord[0] - 12 : chord[0];
        this.piano(movement, bass, start + 0.7, 0.045, -0.15);
      }
      if (index % 16 === 7 && movement === 'sunlit') this.piano(movement, chord[3] + 12, start + 6.4, 0.044, 0.55);
    });
    this.nextBar = start + BAR_SECONDS;
  }

  private bow(movement: Movement, pitch: number, at: number, voice: number) {
    const ctx = this.context;
    const string = ctx.createOscillator();
    const vibrato = ctx.createOscillator();
    const vibratoDepth = ctx.createGain();
    const envelope = ctx.createGain();
    const stereo = ctx.createStereoPanner();
    const volume = voice === 0 ? 0.087 : 0.051;
    const end = at + BAR_SECONDS + 3.8;
    string.setPeriodicWave(this.stringWaves[movement]);
    string.frequency.value = hz(pitch);
    string.detune.value = [0, -2, 3, -3][voice];
    vibrato.frequency.value = [2.7, 3.15, 3.6, 4.1][voice];
    vibratoDepth.gain.setValueAtTime(0, at);
    vibratoDepth.gain.linearRampToValueAtTime(voice === 0 ? 1.8 : 4.8, at + 3.7);
    vibrato.connect(vibratoDepth).connect(string.detune);
    stereo.pan.value = PAN[voice];
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(volume * 0.3, at + 0.8 + voice * 0.17);
    envelope.gain.linearRampToValueAtTime(volume, at + 2.8 + voice * 0.2);
    envelope.gain.linearRampToValueAtTime(volume * 0.55, at + 7.3);
    envelope.gain.linearRampToValueAtTime(0, end);
    string.connect(envelope).connect(stereo).connect(this.buses[movement]);
    string.onended = () => {
      string.disconnect();
      vibrato.disconnect();
      vibratoDepth.disconnect();
      envelope.disconnect();
      stereo.disconnect();
    };
    string.start(at);
    vibrato.start(at);
    string.stop(end);
    vibrato.stop(end);
  }

  private piano(movement: Movement, pitch: number, at: number, volume: number, pan: number) {
    const ctx = this.context;
    const stereo = ctx.createStereoPanner();
    const [decay, strike] = SCORES[movement].piano;
    const frequency = hz(pitch);
    stereo.pan.value = pan;
    stereo.connect(this.buses[movement]);
    PIANO_PARTIALS.forEach((partial, i) => {
      const string = ctx.createOscillator();
      const envelope = ctx.createGain();
      const attackEnd = at + 0.033 - i * 0.005;
      const releaseEnd = attackEnd + decay * partial.decay;
      const peak = volume * partial.gain * strike ** (i * 0.46);
      string.frequency.value = frequency * partial.ratio;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(peak, attackEnd);
      envelope.gain.exponentialRampToValueAtTime(peak * 0.24, attackEnd + decay * partial.decay * 0.29);
      envelope.gain.exponentialRampToValueAtTime(0.00001, releaseEnd);
      string.connect(envelope).connect(stereo);
      string.onended = () => {
        string.disconnect();
        envelope.disconnect();
        if (i === 0) stereo.disconnect();
      };
      string.start(at);
      string.stop(releaseEnd);
    });
  }

  dispose() {
    clearInterval(this.timer);
    Object.values(this.buses).forEach((bus) => bus.disconnect());
  }
}
