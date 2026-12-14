import { OceanScore } from './oceanScore';

function makeMusicReverb(ctx: AudioContext) {
  const sampleRate = ctx.sampleRate;
  const impulse = ctx.createBuffer(2, Math.round(sampleRate * 4.4), sampleRate);
  const lowMix = 1 - Math.exp(-2 * Math.PI * 1750 / sampleRate);
  const darkMix = 1 - Math.exp(-2 * Math.PI * 480 / sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const samples = impulse.getChannelData(channel);
    let seed = 842631 + channel * 200131;
    let low = 0;
    let dark = 0;
    const preDelay = Math.round((0.049 + channel * 0.012) * sampleRate);
    for (let i = preDelay; i < samples.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      low += (noise - low) * lowMix;
      dark += (low - dark) * darkMix;
      const t = (i - preDelay) / sampleRate;
      const fade = Math.min(1, t * 23) * Math.min(1, (samples.length - i) / (sampleRate * 0.2));
      samples[i] = fade * ((low - dark) * 0.45 * Math.exp(-2.9 * t) + dark * 0.35 * Math.exp(-1.66 * t));
    }
    [0.022, 0.034, 0.053, 0.086].forEach((time, i) => {
      const offset = Math.round((time + channel * (0.006 + i * 0.002)) * sampleRate);
      const width = Math.round(sampleRate * 0.0023);
      for (let j = 0; j < width; j++) {
        samples[offset + j] += Math.sin(Math.PI * j / width) * Math.sin(j * 0.28) * 0.24 / (1 + i * 0.4);
      }
    });
  }
  return impulse;
}

export class OceanAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private musicBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private score: OceanScore | null = null;
  private muted = false;
  private initialized = false;
  private musicVolume = 0.75;
  private effectsVolume = 0.8;

  public setLevels(music: number, effects: number): void {
    this.musicVolume = music;
    this.effectsVolume = effects;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.musicBus?.gain.setTargetAtTime(music, now, 0.12);
    this.effectsBus?.gain.setTargetAtTime(effects, now, 0.12);
  }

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
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -13;
      limiter.knee.value = 14;
      limiter.ratio.value = 4;
      limiter.attack.value = 0.008;
      limiter.release.value = 0.3;
      master.connect(limiter).connect(ctx.destination);
      this.masterGain = master;

      const effects = ctx.createGain();
      effects.gain.value = this.effectsVolume;
      effects.connect(master);
      this.effectsBus = effects;
      const music = ctx.createGain();
      music.gain.value = this.musicVolume;
      music.connect(master);
      this.musicBus = music;

      const reverb = ctx.createConvolver();
      reverb.buffer = makeMusicReverb(ctx);
      const reverbFilter = ctx.createBiquadFilter();
      reverbFilter.type = 'highpass';
      reverbFilter.frequency.value = 125;
      const wetBus = ctx.createGain();
      wetBus.gain.value = 0.30;
      music.connect(reverbFilter).connect(reverb).connect(wetBus).connect(master);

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
      droneGain.connect(effects);
      noise.start();

      this.droneFilter = droneFilter;
      this.droneGain = droneGain;

      this.score = new OceanScore(ctx, music);
      this.initialized = true;
    } catch {
      // AudioContext unavailable in restricted environments
    }
  }

  public updateAmbience(depthM: number, speedMps: number, active: boolean, title = false): void {
    if (!this.ctx || !this.droneFilter || !this.droneGain) return;
    const now = this.ctx.currentTime;

    this.score?.update(depthM, title);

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

  }

  public playSwimStroke(): void {
    if (this.muted || !this.ctx || !this.effectsBus) return;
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
    gain.connect(this.effectsBus);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  public playPickupChime(): void {
    if (this.muted || !this.ctx || !this.effectsBus) return;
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
    gain.connect(this.effectsBus);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playSonarPing(): void {
    if (this.muted || !this.ctx || !this.effectsBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.6);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.75);
    osc.connect(gain);
    gain.connect(this.effectsBus);
    osc.start(now);
    osc.stop(now + 0.78);
  }

  public playSurfaceBreach(): void {
    if (this.muted || !this.ctx || !this.effectsBus) return;
    const now = this.ctx.currentTime;
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.effectsBus) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(gain);
      gain.connect(this.effectsBus);
      osc.start(t);
      osc.stop(t + 0.56);
    });
  }

  public playHazardHit(): void {
    // Kept as a gentle low thud only if needed; unused in peaceful exploration
    if (this.muted || !this.ctx || !this.effectsBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.2);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.effectsBus);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public dispose(): void {
    this.score?.dispose();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
