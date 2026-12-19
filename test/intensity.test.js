// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { IntensityEngine } = require('../src/intensity');
const { DEFAULTS } = require('../src/config');

function make(over = {}) {
  let t = 0;
  const cfg = { ...DEFAULTS, ...over };
  const e = new IntensityEngine(() => cfg, () => t);
  return { e, at: (ms) => { t = ms; return e.tick(); } };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('fade goes from full strength to zero over its duration', () => {
  const { e, at } = make();
  e.trigger({ amount: 0.6, durationMs: 1000, pattern: 'fade' });
  near(at(0), 0.6);
  near(at(500), 0.3);
  assert.equal(at(1000), 0);
  assert.equal(e.effects.length, 0);
});

test('hold, pulse and silence patterns', () => {
  const { e, at } = make();
  e.trigger({ amount: 0.4, durationMs: 1000, pattern: 'pulse' });
  near(at(100), 0.4);
  near(at(300), 0);
  e.trigger({ amount: 0.5, durationMs: 2000, pattern: 'hold' }); // starts at 300
  near(at(600), 0.9); // pulse on (500-750) + hold
  e.trigger({ durationMs: 500, pattern: 'silence' }); // starts at 600
  assert.equal(at(700), 0);
  near(at(1200), 0.5); // silence and pulse over, hold remains
});

test('effects stack, base only while active, capped by max', () => {
  const { e, at } = make({ baseIntensity: 0.2, maxIntensity: 0.7 });
  assert.equal(at(0), 0);
  e.active = true;
  near(at(0), 0.2);
  e.trigger({ amount: 0.3, durationMs: 1000, pattern: 'hold' });
  near(at(0), 0.5);
  e.trigger({ amount: 0.9, durationMs: 1000, pattern: 'hold' });
  near(at(0), 0.7);
});

test('low health heartbeat and pause', () => {
  const { e, at } = make();
  e.heartbeat = 0.3;
  near(at(50), 0.3);
  near(at(200), 0);
  near(at(300), 0.21);
  e.paused = true;
  assert.equal(at(1050), 0);
});
