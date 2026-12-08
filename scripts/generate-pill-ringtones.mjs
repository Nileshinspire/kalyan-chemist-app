/*
 * Synthesises the bundled Pill Reminder alarm tones into public/audio/ringtones.
 *
 * Run with: node scripts/generate-pill-ringtones.mjs
 *
 * Every tone is an 8-second, seamlessly loopable mono WAV at 22.05 kHz. The last
 * few seconds are rendered as a tail and folded back onto the start of the loop,
 * so a repeating alarm has no click or silent gap at the seam. These are original
 * synthesised tones, so no third-party audio licence applies.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SR = 22050;
const LOOP = 8; // seconds
const TAIL = 3; // seconds folded back to the start
const SEMIS = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };

function hz(name) {
  const m = /^([A-G]#?)(-?\d)$/.exec(name);
  const midi = 12 * (Number(m[2]) + 1) + SEMIS[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const total = Math.round((LOOP + TAIL) * SR);
const buf = () => new Float64Array(total);

/** Struck tone (bell, piano, marimba, chime): attack + exponential decay. */
function strike(out, { freq, at, amp, decay = 0.8, attack = 0.006, partials = [[1, 1]] }) {
  const start = Math.round(at * SR);
  const length = Math.round(Math.min(TAIL + 0.4, decay * 6) * SR);
  for (let k = 0; k < length; k++) {
    const idx = start + k;
    if (idx >= out.length) break;
    const t = k / SR;
    const env = Math.min(1, t / attack) * Math.exp(-t / decay);
    let sample = 0;
    for (const [mult, level] of partials) {
      const f = freq * mult;
      if (f > SR / 2 - 500) continue;
      sample += level * Math.sin(2 * Math.PI * f * t);
    }
    out[idx] += amp * env * sample;
  }
}

/** Sustained pad: slow cosine attack, hold, cosine release. */
function pad(out, { freq, at, dur, amp, attack = 0.6, release = 1.2, partials = [[1, 1]] }) {
  const start = Math.round(at * SR);
  const length = Math.round((dur + release) * SR);
  for (let k = 0; k < length; k++) {
    const idx = start + k;
    if (idx >= out.length) break;
    const t = k / SR;
    let env;
    if (t < attack) env = 0.5 - 0.5 * Math.cos((Math.PI * t) / attack);
    else if (t <= dur) env = 1;
    else env = 0.5 + 0.5 * Math.cos((Math.PI * Math.min(1, (t - dur) / release)));
    let sample = 0;
    for (const [mult, level] of partials) {
      const f = freq * mult;
      if (f > SR / 2 - 500) continue;
      sample += level * Math.sin(2 * Math.PI * f * t);
    }
    out[idx] += amp * env * sample;
  }
}

const BELL = [
  [1, 1],
  [2.0, 0.45],
  [2.76, 0.3],
  [5.4, 0.12],
  [8.9, 0.05],
];
const PIANO = [
  [1, 1],
  [2, 0.42],
  [3, 0.2],
  [4, 0.09],
  [5, 0.035],
];
const PLUCK = [
  [1, 1],
  [2, 0.28],
  [4, 0.08],
];
const MARIMBA = [
  [1, 1],
  [4, 0.3],
];
const BEEP = [
  [1, 1],
  [3, 0.1],
];
const CHIME = [
  [1, 1],
  [2, 0.24],
  [3, 0.07],
];

const tones = {
  // Classic Alarm: two-tone alarm clock, ding (E5) then dong (C5), every 1.6 s.
  classic(out) {
    for (let bar = 0; bar < LOOP / 1.6; bar++) {
      const t0 = bar * 1.6;
      strike(out, { freq: hz("E5"), at: t0, amp: 0.5, decay: 0.34, partials: BELL });
      strike(out, { freq: hz("C5"), at: t0 + 0.8, amp: 0.45, decay: 0.4, partials: BELL });
    }
  },

  // Gentle Morning Alarm: soft rising arpeggio over slowly moving chords.
  gentle(out) {
    const chords = [
      ["C4", "E4", "G4"],
      ["A3", "C4", "E4"],
      ["F3", "A3", "C4"],
      ["G3", "B3", "D4"],
    ];
    for (let bar = 0; bar < LOOP / 2; bar++) {
      const t0 = bar * 2;
      for (const note of chords[bar]) {
        pad(out, { freq: hz(note), at: t0, dur: 1.7, amp: 0.07, attack: 0.5, release: 1.3 });
      }
      ["C5", "E5", "G5"].forEach((note, i) => {
        strike(out, {
          freq: hz(note),
          at: t0 + i * 0.5,
          amp: 0.2,
          decay: 0.9,
          partials: [
            [1, 1],
            [2, 0.15],
          ],
        });
      });
    }
  },

  // Soft Digital Alarm: rounded triple beep, every 1.6 s.
  digital(out) {
    for (let bar = 0; bar < LOOP / 1.6; bar++) {
      const t0 = bar * 1.6;
      [0, 0.24, 0.48].forEach((offset) => {
        strike(out, { freq: hz("A5"), at: t0 + offset, amp: 0.16, decay: 0.075, attack: 0.008, partials: BEEP });
      });
    }
  },

  // Premium Bell: warm alternating bell strikes with a long, smooth decay.
  bell(out) {
    const notes = ["C5", "G5", "E5", "C5"];
    for (let i = 0; i < LOOP / 2; i++) {
      strike(out, { freq: hz(notes[i]), at: i * 2, amp: 0.3, decay: 2.4, partials: BELL });
    }
  },

  // Calm Reminder: low, unhurried two-note chime every 4 s.
  calm(out) {
    for (let bar = 0; bar < LOOP / 4; bar++) {
      const t0 = bar * 4;
      strike(out, { freq: hz("G4"), at: t0, amp: 0.26, decay: 2.2, partials: CHIME });
      strike(out, { freq: hz("D4"), at: t0 + 1.2, amp: 0.22, decay: 2.4, partials: CHIME });
    }
  },

  // Bright morning chime: rising three-note sparkle every 2 s.
  morning(out) {
    for (let bar = 0; bar < LOOP / 2; bar++) {
      const t0 = bar * 2;
      ["E5", "G5", "B5"].forEach((note, i) => {
        strike(out, { freq: hz(note), at: t0 + i * 0.35, amp: 0.2, decay: 0.8, partials: PLUCK });
      });
    }
  },

  // Soft Piano Reminder: gentle four-note phrase over low bass notes.
  piano(out) {
    const melody = ["C5", "E5", "G5", "E5"];
    for (let bar = 0; bar < LOOP / 4; bar++) {
      const t0 = bar * 4;
      strike(out, { freq: hz("C3"), at: t0, amp: 0.13, decay: 2.2, partials: PIANO });
      strike(out, { freq: hz("G3"), at: t0, amp: 0.09, decay: 2.0, partials: PIANO });
      melody.forEach((note, i) => {
        strike(out, { freq: hz(note), at: t0 + i * 0.55, amp: 0.21, decay: 1.1, partials: PIANO });
      });
    }
  },

  // Modern Clock Alarm: crisp marimba motif, every 1.6 s.
  modern(out) {
    for (let bar = 0; bar < LOOP / 1.6; bar++) {
      const t0 = bar * 1.6;
      ["A5", "C6", "A5"].forEach((note, i) => {
        strike(out, { freq: hz(note), at: t0 + i * 0.28, amp: 0.2, decay: 0.5, partials: MARIMBA });
      });
    }
  },

  // Pleasant Wake-up Tone: rising major phrase over a warm pad, every 4 s.
  wake(out) {
    const rise = ["C5", "D5", "E5", "G5", "A5", "C6"];
    for (let bar = 0; bar < LOOP / 4; bar++) {
      const t0 = bar * 4;
      pad(out, { freq: hz("C4"), at: t0, dur: 2.6, amp: 0.08, attack: 0.7, release: 1.4 });
      pad(out, { freq: hz("G4"), at: t0, dur: 2.6, amp: 0.05, attack: 0.8, release: 1.4 });
      rise.forEach((note, i) => {
        strike(out, {
          freq: hz(note),
          at: t0 + i * 0.32,
          amp: 0.18,
          decay: 0.7,
          partials: [
            [1, 1],
            [2, 0.22],
            [3, 0.06],
          ],
        });
      });
    }
  },
};

function toWav(samples) {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    pcm.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const outDir = fileURLToPath(new URL("../public/audio/ringtones/", import.meta.url));
mkdirSync(outDir, { recursive: true });

for (const [name, render] of Object.entries(tones)) {
  const out = buf();
  render(out);
  // Fold the decaying tail back over the start so the loop point is seamless.
  const loopSamples = LOOP * SR;
  const folded = new Float64Array(loopSamples);
  for (let i = 0; i < loopSamples; i++) folded[i] = out[i];
  for (let i = 0; i < out.length - loopSamples; i++) folded[i] += out[loopSamples + i];

  let peak = 0;
  for (const v of folded) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? 0.88 / peak : 1;
  for (let i = 0; i < folded.length; i++) folded[i] *= gain;

  const bytes = toWav(folded);
  writeFileSync(new URL(`${name}.wav`, `file://${outDir}`), bytes);
  console.log(`${name}.wav`, `${(bytes.length / 1024).toFixed(0)} KB`);
}
