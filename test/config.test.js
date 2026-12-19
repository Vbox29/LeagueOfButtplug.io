// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ConfigStore, DEFAULTS } = require('../src/config');

test('config keeps known settings, drops junk and saves updates', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lob-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ maxIntensity: 0.5, bogus: 1, events: { kill: { amount: 'x', holdMs: 5 } } }));
  const s = new ConfigStore(dir);
  assert.equal(s.value.maxIntensity, 0.5);
  assert.equal(s.value.bogus, undefined);
  assert.equal(s.value.events.kill.amount, DEFAULTS.events.kill.amount);
  s.update({ events: { death: { pattern: 'silence' } } });
  assert.equal(new ConfigStore(dir).value.events.death.pattern, 'silence');
  assert.equal(new ConfigStore(dir).value.events.death.durationMs, DEFAULTS.events.death.durationMs);
  s.reset();
  assert.equal(new ConfigStore(dir).value.maxIntensity, 1);
});
