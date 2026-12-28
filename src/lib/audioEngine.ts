import { VoicePreset } from "../types/editor";

let sharedAudioCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedAudioCtx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export async function extractWaveformAndBeats(blob: Blob, bars = 120): Promise<{ waveform: number[]; beats: number[]; duration: number }> {
  const ctx = getAudioContext();
  const arrayBuffer = await blob.arrayBuffer();
  const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  const rawData = audioBuffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(rawData.length / bars));
  const waveform: number[] = [];

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    let sum = 0;
    for (let j = 0; j < blockSize && start + j < rawData.length; j++) {
      const val = Math.abs(rawData[start + j]);
      if (val > sum) sum = val;
    }
    waveform.push(Number(Math.min(1, sum).toFixed(3)));
  }

  // Real energy-onset beat detection (windowed RMS spike detector)
  const sr = audioBuffer.sampleRate;
  const hop = Math.floor(sr * 0.05); // 50ms windows
  const energies: number[] = [];
  for (let i = 0; i < rawData.length - hop; i += hop) {
    let e = 0;
    for (let j = 0; j < hop; j++) {
      const s = rawData[i + j];
      e += s * s;
    }
    energies.push(Math.sqrt(e / hop));
  }

  const beats: number[] = [];
  const win = 16; // 0.8s local average
  let lastBeat = -0.35;
  for (let i = win; i < energies.length - 1; i++) {
    let avg = 0;
    for (let k = i - win; k < i; k++) avg += energies[k];
    avg /= win;
    const t = (i * hop) / sr;
    if (energies[i] > avg * 1.48 && energies[i] > 0.06 && energies[i] >= energies[i - 1] && energies[i] >= energies[i + 1]) {
      if (t - lastBeat >= 0.35) {
        beats.push(Number(t.toFixed(2)));
        lastBeat = t;
      }
    }
  }

  return { waveform, beats: beats.slice(0, 120), duration: audioBuffer.duration };
}

export function getVoicePresetConfig(preset: VoicePreset): { playbackRateMul: number; bass: number; mid: number; treble: number; hpFreq: number; lpFreq: number } {
  switch (preset) {
    case "deep":
      return { playbackRateMul: 0.78, bass: 6, mid: -1, treble: -3, hpFreq: 40, lpFreq: 12000 };
    case "chipmunk":
      return { playbackRateMul: 1.38, bass: -4, mid: 2, treble: 5, hpFreq: 180, lpFreq: 16000 };
    case "radio":
      return { playbackRateMul: 1.0, bass: -12, mid: 8, treble: -8, hpFreq: 450, lpFreq: 3200 };
    case "cathedral":
      return { playbackRateMul: 0.96, bass: 3, mid: 1, treble: 4, hpFreq: 80, lpFreq: 11000 };
    default:
      return { playbackRateMul: 1.0, bass: 0, mid: 0, treble: 0, hpFreq: 20, lpFreq: 20000 };
  }
}

export type BuiltInSfxId = "whoosh" | "boom" | "riser" | "click" | "vinyl" | "ambient" | "lofiBeat";

export interface BuiltInSfxInfo {
  id: BuiltInSfxId;
  name: string;
  category: "SFX" | "Music";
  duration: number;
  description: string;
}

export const BUILT_IN_SFX: BuiltInSfxInfo[] = [
  { id: "whoosh", name: "Transition Whoosh", category: "SFX", duration: 1.1, description: "Sweeping filtered air pass" },
  { id: "boom", name: "Cinematic Sub Boom", category: "SFX", duration: 2.2, description: "Deep trailer impact hit" },
  { id: "riser", name: "Tension Riser", category: "SFX", duration: 3.0, description: "Rising pitch build-up" },
  { id: "click", name: "Camera Shutter", category: "SFX", duration: 0.35, description: "Crisp mechanical snap" },
  { id: "vinyl", name: "Warm Vinyl Texture", category: "Music", duration: 6.0, description: "Subtle analog crackle bed" },
  { id: "ambient", name: "Cinema Pad (A minor)", category: "Music", duration: 8.0, description: "Warm harmonic synth bed" },
  { id: "lofiBeat", name: "Lo-Fi Pulse Loop (96 BPM)", category: "Music", duration: 10.0, description: "Synced kick, snare & hat groove" },
];

function writeWavFromSamples(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export async function generateBuiltInSfxBlob(id: BuiltInSfxId): Promise<{ blob: Blob; duration: number; beats: number[] }> {
  const sr = 24000;
  const info = BUILT_IN_SFX.find((s) => s.id === id) || BUILT_IN_SFX[0];
  const len = Math.floor(sr * info.duration);
  const data = new Float32Array(len);
  let beats: number[] = [];

  if (id === "whoosh") {
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const p = i / len;
      const env = Math.sin(p * Math.PI) ** 1.6;
      const cutoff = 0.04 + Math.sin(p * Math.PI) * 0.35;
      const noise = Math.random() * 2 - 1;
      lp += (noise - lp) * cutoff;
      data[i] = lp * env * 0.9;
    }
  } else if (id === "boom") {
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const freq = 110 * Math.exp(-t * 3.2) + 36;
      const env = Math.exp(-t * 1.65);
      const sub = Math.sin(2 * Math.PI * freq * t);
      const punch = Math.exp(-t * 25) * (Math.random() * 2 - 1) * 0.45;
      data[i] = (sub * 0.85 + punch) * env;
    }
    beats = [0];
  } else if (id === "riser") {
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const p = i / len;
      const freq = 90 + p * p * 820;
      phase += (2 * Math.PI * freq) / sr;
      const env = p ** 1.8 * (1 - Math.max(0, (p - 0.94) / 0.06));
      const noise = Math.random() * 2 - 1;
      lp += (noise - lp) * (0.02 + p * 0.28);
      data[i] = (Math.sin(phase) * 0.4 + lp * 0.6) * env * 0.75;
    }
    beats = [Number((info.duration * 0.92).toFixed(2))];
  } else if (id === "click") {
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env1 = Math.exp(-t * 120);
      const env2 = t > 0.07 ? Math.exp(-(t - 0.07) * 90) : 0;
      data[i] = ((Math.random() * 2 - 1) * env1 * 0.8 + (Math.random() * 2 - 1) * env2 * 0.6) * 0.9;
    }
  } else if (id === "vinyl") {
    for (let i = 0; i < len; i++) {
      const hiss = (Math.random() * 2 - 1) * 0.025;
      const pop = Math.random() < 0.0018 ? (Math.random() * 2 - 1) * 0.32 : 0;
      data[i] = hiss + pop;
    }
  } else if (id === "ambient") {
    const freqs = [220, 261.63, 329.63, 392.0]; // A minor 7 pad
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const p = i / len;
      const env = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.18);
      let s = 0;
      for (const f of freqs) {
        s += Math.sin(2 * Math.PI * f * t + Math.sin(t * 0.7) * 0.3) * 0.18;
      }
      data[i] = s * env;
    }
  } else if (id === "lofiBeat") {
    const bpm = 96;
    const beatSec = 60 / bpm;
    beats = [];
    for (let b = 0; b * beatSec < info.duration; b++) {
      beats.push(Number((b * beatSec).toFixed(2)));
    }
    const chords = [
      [174.61, 220, 261.63],
      [196, 246.94, 293.66],
      [164.81, 196, 246.94],
      [146.83, 174.61, 220],
    ];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const beatPos = t / beatSec;
      const stepInBar = beatPos % 4;
      const frac = beatPos % 1;
      const barIdx = Math.floor(beatPos / 4) % chords.length;

      // Soft kick on 0 and 2.5
      let kick = 0;
      if (stepInBar < 0.35) {
        const kt = stepInBar * beatSec;
        kick = Math.sin(2 * Math.PI * (120 * Math.exp(-kt * 18) + 46) * kt) * Math.exp(-kt * 10) * 0.55;
      } else if (stepInBar >= 2.5 && stepInBar < 2.85) {
        const kt = (stepInBar - 2.5) * beatSec;
        kick = Math.sin(2 * Math.PI * (120 * Math.exp(-kt * 18) + 46) * kt) * Math.exp(-kt * 10) * 0.48;
      }

      // Brushed snare on 1 and 3
      let snare = 0;
      if ((stepInBar >= 1 && stepInBar < 1.25) || (stepInBar >= 3 && stepInBar < 3.25)) {
        const st = (stepInBar % 2) >= 1 ? (stepInBar % 1) * beatSec : 1;
        snare = (Math.random() * 2 - 1) * Math.exp(-st * 22) * 0.25;
      }

      // Hi-hat eighth notes
      const hatFrac = (beatPos * 2) % 1;
      const hat = (Math.random() * 2 - 1) * Math.exp(-(hatFrac * beatSec * 0.5) * 48) * 0.08;

      // Warm electric piano chord
      const chord = chords[barIdx];
      let keys = 0;
      const chordEnv = Math.exp(-((beatPos % 4) * beatSec) * 0.85) * 0.12;
      for (const f of chord) keys += Math.sin(2 * Math.PI * f * t);
      keys *= chordEnv;

      const masterEnv = Math.min(1, t / 0.1) * Math.min(1, (info.duration - t) / 0.2);
      data[i] = (kick + snare + hat + keys + (frac < 0 ? 0 : 0)) * masterEnv;
    }
  }

  return { blob: writeWavFromSamples(data, sr), duration: info.duration, beats };
}
