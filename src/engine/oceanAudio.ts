// Encompassing procedural ambient music + spatial underwater soundscape (pure Web Audio API)
const CHORD_PROGRESSION = [
  // Cmaj9 -> Fmaj9 -> Am11 -> G6sus4 (serene oceanic Lydian/Aeolian voicings in Hz)
  [130.81, 196.0, 246.94, 293.66],
  [174.61, 220.0, 261.63, 329.63],
  [110.0, 164.81, 220.0, 246.94],
  [98.0, 146.83, 220.0, 261.63],
];

const PENTATONIC_BELLS = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class OceanAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private padOscs: OscillatorNode[] = [];
  private padGains: GainNode[] = [];
  private muted = false;
  private initialized = false;
  private chordIndex = 0;
  private lastChordAt = 0;
  private nextChimeAt = 0;
  private nextWhaleAt = 0;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.12);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.9;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Spatial Cathedral Echo Network (warm underwater reverberation)
      const echoDelay = ctx.createDelay(1.5);
      echoDelay.delayTime.value = 0.42;
      const echoFeedback = ctx.createGain();
      echoFeedback.gain.value = 0.46;
      const echoFilter = ctx.createBiquadFilter();
      echoFilter.type = 'lowpass';
      echoFilter.frequency.value = 1150;

      const wetBus = ctx.createGain();
      wetBus.gain.value = 0.55;
      echoDelay.connect(echoFilter);
      echoFilter.connect(echoFeedback);
      echoFeedback.connect(echoDelay);
      echoFilter.connect(wetBus);
      wetBus.connect(master);

      // 1. Continuous Filtered Ocean Current Bed
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.03 * white) / 1.03;
        lastOut = output[i];
        output[i] *= 2.4;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 180;

      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.05;

      noise.connect(droneFilter);
      droneFilter.connect(droneGain);
      droneGain.connect(master);
      noise.start();

      this.droneFilter = droneFilter;
      this.droneGain = droneGain;

      // 2. Encompassing Polyphonic Ambient Music Pad (4 detuned voice pairs)
      const musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 540;
      musicFilter.Q.value = 0.9;

      const musicBus = ctx.createGain();
      musicBus.gain.value = 0.14;
      musicFilter.connect(musicBus);
      musicBus.connect(master);
      musicBus.connect(echoDelay);

      const initialChord = CHORD_PROGRESSION[0];
      for (let i = 0; i < initialChord.length; i++) {
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        oscA.type = i === 0 ? 'sine' : 'triangle';
        oscB.type = 'sine';
        oscA.frequency.value = initialChord[i];
        oscB.frequency.value = initialChord[i] * 1.0038; // lush slow chorus shimmer

        const voiceGain = ctx.createGain();
        voiceGain.gain.value = i === 0 ? 0.34 : 0.22;

        oscA.connect(voiceGain);
        oscB.connect(voiceGain);
        voiceGain.connect(musicFilter);
        oscA.start();
        oscB.start();

        this.padOscs.push(oscA, oscB);
        this.padGains.push(voiceGain);
      }

      this.musicFilter = musicFilter;
      this.musicBus = musicBus;
      this.lastChordAt = ctx.currentTime;
      this.nextChimeAt = ctx.currentTime + 2.2;
      this.nextWhaleAt = ctx.currentTime + 5.0;
      this.initialized = true;
    } catch {
      // AudioContext unavailable in restricted environments
    }
  }

  private playAmbientChime(freq: number): void {
    if (!this.ctx || !this.musicFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 2.8);
    osc.connect(gain);
    gain.connect(this.musicFilter);
    osc.start(now);
    osc.stop(now + 2.85);
  }

  private playDistantWhaleSong(): void {
    if (!this.ctx || !this.musicFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = 155 + Math.random() * 55;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base * 1.32, now + 1.1);
    osc.frequency.exponentialRampToValueAtTime(base * 0.84, now + 3.2);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.65);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 3.4);
    osc.connect(gain);
    gain.connect(this.musicFilter);
    osc.start(now);
    osc.stop(now + 3.45);
  }

  public updateAmbience(depthM: number, speedMps: number, active: boolean): void {
    if (!this.ctx || !this.droneFilter || !this.droneGain) return;
    const now = this.ctx.currentTime;

    if (this.muted) {
      this.droneGain.gain.setTargetAtTime(0, now, 0.15);
      if (this.musicBus) this.musicBus.gain.setTargetAtTime(0, now, 0.15);
      return;
    }

    const aboveWater = depthM <= 0;
    const cutoff = aboveWater
      ? 480
      : Math.max(95, 290 - depthM * 0.04) + Math.min(220, speedMps * 8);
    const droneVol = active
      ? aboveWater
        ? 0.035
        : Math.min(0.12, 0.045 + speedMps * 0.0022)
      : 0.03;

    this.droneFilter.frequency.setTargetAtTime(cutoff, now, 0.18);
    this.droneGain.gain.setTargetAtTime(droneVol, now, 0.18);

    // Encompassing music continues serenely across intro, exploration, and pause
    if (this.musicBus && this.musicFilter) {
      const musicVol = active ? 0.16 : 0.12;
      const depthWarmth = Math.max(240, 740 - Math.min(depthM, 2000) * 0.22);
      this.musicBus.gain.setTargetAtTime(musicVol, now, 0.35);
      this.musicFilter.frequency.setTargetAtTime(depthWarmth, now, 0.4);
    }

    // Smooth 7.5-second harmonic chord progression
    if (now - this.lastChordAt >= 7.5 && this.padOscs.length >= 8) {
      this.lastChordAt = now;
      this.chordIndex = (this.chordIndex + 1) % CHORD_PROGRESSION.length;
      const chord = CHORD_PROGRESSION[this.chordIndex];
      for (let i = 0; i < chord.length; i++) {
        const oscA = this.padOscs[i * 2];
        const oscB = this.padOscs[i * 2 + 1];
        if (oscA && oscB) {
          oscA.frequency.setTargetAtTime(chord[i], now, 1.4);
          oscB.frequency.setTargetAtTime(chord[i] * 1.0038, now, 1.4);
        }
      }
    }

    // Sparse shimmering ocean chimes & distant whale harmonics
    if (now >= this.nextChimeAt) {
      this.nextChimeAt = now + 2.4 + Math.random() * 2.6;
      const note = PENTATONIC_BELLS[Math.floor(Math.random() * PENTATONIC_BELLS.length)];
      this.playAmbientChime(note);
    }

    if (now >= this.nextWhaleAt) {
      this.nextWhaleAt = now + 9.0 + Math.random() * 7.0;
      this.playDistantWhaleSong();
    }
  }

  public playSwimStroke(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.32);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(360, now);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  public playPickupChime(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = 520 + Math.random() * 80;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.18);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playSonarPing(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.6);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.75);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.78);
  }

  public playSurfaceBreach(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.56);
    });
  }

  public playHazardHit(): void {
    // Kept as a gentle low thud only if needed; unused in peaceful exploration
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.2);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
