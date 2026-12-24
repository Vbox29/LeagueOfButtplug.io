// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Turns loudness measurements into a toy level from 0 to 1.

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

const ATTACK_MS = 30;
const PEAK_MEMORY_MS = 8000; // auto level forgets old loud moments over this time
const PEAK_FLOOR = 0.03; // so auto level doesn't blow faint noise up to full strength
const FIXED_GAIN = 4; // auto level off: an RMS of 0.25 is full strength
const BEAT_AVG_MS = 700;
const BEAT_RATIO = 1.35; // bass must jump this far above its recent average
const BEAT_GAP_MS = 180;

// Spots sudden jumps in loudness.
export class BeatDetector {
  constructor() {
    this.avg = 0;
    this.since = Infinity;
  }

  step(value, gate, dt) {
    this.since += dt;
    const hit = value >= gate && value > this.avg * BEAT_RATIO && this.since >= BEAT_GAP_MS;
    if (hit) this.since = 0;
    this.avg += (value - this.avg) * (1 - Math.exp(-dt / BEAT_AVG_MS));
    return hit;
  }
}

export class Analyzer {
  constructor(getConfig) {
    this.getConfig = getConfig;
    this.reset();
  }

  reset() {
    this.peak = PEAK_FLOOR;
    this.env = 0;
    this.beats = new BeatDetector();
  }

  // rms: loudness of everything, bass: loudness below ~150 Hz, dt: ms since the last call.
  step(rms, bass, dt) {
    const cfg = this.getConfig();
    const raw = cfg.mode === 'volume' ? rms : bass;
    this.peak = Math.max(raw, PEAK_FLOOR, this.peak * Math.exp(-dt / PEAK_MEMORY_MS));
    const loud = raw >= cfg.gate;
    const strength = clamp01((cfg.autoLevel ? raw / this.peak : raw * FIXED_GAIN) * cfg.sensitivity);

    let target = 0;
    if (cfg.mode === 'beat') {
      if (this.beats.step(bass, cfg.gate, dt)) this.env = Math.max(this.env, strength); // jump up, then settle
    } else if (loud) {
      target = strength ** 1.5; // more contrast between quiet and loud
    }

    const tau = target > this.env ? ATTACK_MS : cfg.releaseMs;
    this.env += (target - this.env) * (1 - Math.exp(-dt / Math.max(1, tau)));
    if (target === 0 && this.env < 0.02) this.env = 0; // really stop, don't fade forever
    return clamp01(Math.min(cfg.maxIntensity, this.env * cfg.maxIntensity));
  }
}
