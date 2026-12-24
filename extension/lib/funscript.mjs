// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Turns measured sound into a funscript: { actions: [{ at: ms, pos: 0..100 }] }.

import { Analyzer, BeatDetector } from './analyzer.mjs';

export const SAMPLE_MS = 40;
const MIN_GAP_MS = 120; // no toy follows points closer together than this
const TOLERANCE = 4; // points of position we may be off by, to keep scripts small
const REST_MS = 1500; // a longer pause between beats becomes a hold instead of a slow slide

// samples: [[rms, bass], ...], one per SAMPLE_MS. cfg: analyzer settings plus style.
export function buildFunscript(samples, cfg, title = '') {
  const actions = cfg.style === 'strokes' ? strokes(samples, cfg) : vibration(samples, cfg);
  return {
    version: '1.0',
    inverted: false,
    range: 100,
    metadata: { title, creator: 'Buttplug Audio Sync', duration: Math.round((samples.length * SAMPLE_MS) / 1000) },
    actions,
  };
}

// Position means strength, for toys that vibrate.
function vibration(samples, cfg) {
  const analyzer = new Analyzer(() => ({ ...cfg, maxIntensity: 1 }));
  const step = Math.round(MIN_GAP_MS / SAMPLE_MS);
  const points = [];
  let peak = 0;
  samples.forEach(([rms, bass], i) => {
    peak = Math.max(peak, analyzer.step(rms, bass, SAMPLE_MS));
    if ((i + 1) % step === 0 || i === samples.length - 1) {
      points.push({ at: (i + 1) * SAMPLE_MS, pos: Math.round(peak * 100) });
      peak = 0;
    }
  });
  if (!points.length) return [];
  points.unshift({ at: 0, pos: 0 });
  points.at(-1).pos = 0; // always end at rest
  return simplify(points);
}

// Position means position, for strokers. Every beat moves to the other end.
function strokes(samples, cfg) {
  const beats = new BeatDetector();
  const channel = cfg.mode === 'volume' ? 0 : 1;
  const loudest = samples.reduce((m, s) => Math.max(m, s[channel]), 0) || 1;
  const actions = [{ at: 0, pos: 50 }];
  let up = false;
  samples.forEach((s, i) => {
    if (!beats.step(s[channel], cfg.gate, SAMPLE_MS)) return;
    const at = i * SAMPLE_MS;
    const prev = actions.at(-1);
    if (at === 0) return;
    up = !up;
    const reach = Math.max(0.2, Math.min(1, Math.sqrt(s[channel] / loudest) * cfg.sensitivity)) * 50;
    if (at - prev.at > REST_MS) actions.push({ at: at - 400, pos: prev.pos });
    actions.push({ at, pos: Math.round(up ? 50 + reach : 50 - reach) });
  });
  return actions;
}

// Ramer-Douglas-Peucker on height only, without recursion: drop points a straight line already covers.
function simplify(points) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const slope = (points[b].pos - points[a].pos) / (points[b].at - points[a].at);
    let worst = TOLERANCE;
    let index = -1;
    for (let i = a + 1; i < b; i++) {
      const off = Math.abs(points[i].pos - (points[a].pos + slope * (points[i].at - points[a].at)));
      if (off > worst) { worst = off; index = i; }
    }
    if (index > 0) { keep[index] = 1; stack.push([a, index], [index, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

// Same measurements as meter-worklet.js, for a decoded file.
export async function measure(channels, sampleRate, onProgress = async () => {}) {
  const size = Math.round((sampleRate * SAMPLE_MS) / 1000);
  const count = Math.floor(channels[0].length / size);
  const filters = channels.map(() => [lowpass(150, sampleRate), lowpass(150, sampleRate)]);
  const samples = [];
  for (let i = 0; i < count; i++) {
    let all = 0;
    let low = 0;
    channels.forEach((data, c) => {
      const [f1, f2] = filters[c];
      for (let n = i * size; n < (i + 1) * size; n++) {
        const b = f2(f1(data[n]));
        all += data[n] * data[n];
        low += b * b;
      }
    });
    const total = size * channels.length;
    samples.push([Math.sqrt(all / total), Math.sqrt(low / total)]);
    if (i % 5000 === 4999) await onProgress(i / count);
  }
  return samples;
}

function lowpass(freq, rate) {
  const w = (2 * Math.PI * freq) / rate;
  const alpha = Math.sin(w) / Math.SQRT2;
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b1 = (1 - cos) / a0;
  const b0 = b1 / 2;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

// Players find a script by the video's file name.
export function scriptName(name) {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  return (base || 'recording') + '.funscript';
}
