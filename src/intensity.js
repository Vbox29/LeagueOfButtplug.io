// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// The intensity engine. Every trigger starts an "effect": a strength, a duration and a pattern.
// Effects stack on top of the base level and are capped at the max level.
// A "silence" effect forces the toy off for its duration (like OverStim's death silence).

const { EventEmitter } = require('events');

const PATTERNS = ['fade', 'hold', 'pulse', 'wave', 'ramp', 'silence'];

// Value of one effect, t ms after it started (0..durationMs).
function patternValue(pattern, amount, t, durationMs) {
  const p = durationMs > 0 ? t / durationMs : 1;
  switch (pattern) {
    case 'hold':
      return amount;
    case 'pulse':
      return Math.floor(t / 250) % 2 === 0 ? amount : 0;
    case 'wave':
      return amount * (0.5 - 0.5 * Math.cos((t / 1000) * 2 * Math.PI));
    case 'ramp': // builds up, then drops off at the end
      return amount * Math.min(1, p * 1.25);
    case 'fade':
    default:
      return amount * (1 - p);
  }
}

class IntensityEngine extends EventEmitter {
  constructor(getConfig, now = () => Date.now()) {
    super();
    this.getConfig = getConfig;
    this.now = now;
    this.effects = [];
    this.active = false; // true while a game (or simulation) is running
    this.paused = false;
    this.heartbeat = 0; // continuous low-health heartbeat strength (0 = off)
  }

  // Start an effect. amount 0..1, durationMs > 0.
  trigger({ amount = 0, durationMs = 1000, pattern = 'fade', reason = '' }) {
    if (!PATTERNS.includes(pattern)) pattern = 'fade';
    if (pattern !== 'silence' && !(amount > 0)) return;
    if (!(durationMs > 0)) return;
    const start = this.now();
    this.effects.push({ amount: clamp01(amount), durationMs, pattern, start, end: start + durationMs, reason });
    this.emit('trigger', { amount, durationMs, pattern, reason });
  }

  tick() {
    const t = this.now();
    this.effects = this.effects.filter((e) => e.end > t);
    return this.level();
  }

  level() {
    const cfg = this.getConfig();
    if (this.paused) return 0;
    const t = this.now();
    let sum = this.active ? cfg.baseIntensity : 0;
    if (this.heartbeat > 0) sum += heartbeatValue(this.heartbeat, t);
    for (const e of this.effects) {
      if (e.end <= t) continue;
      if (e.pattern === 'silence') return 0;
      sum += patternValue(e.pattern, e.amount, t - e.start, e.durationMs);
    }
    return clamp01(Math.min(cfg.maxIntensity, sum));
  }

  reset() {
    this.effects = [];
    this.heartbeat = 0;
  }
}

// Two quick beats per second, like a heartbeat.
function heartbeatValue(amount, t) {
  const m = t % 1000;
  if (m < 120) return amount;
  if (m >= 250 && m < 370) return amount * 0.7;
  return 0;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

module.exports = { IntensityEngine, PATTERNS, patternValue, heartbeatValue, clamp01 };
