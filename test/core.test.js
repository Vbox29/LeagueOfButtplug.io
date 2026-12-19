// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ConfigStore } = require('../src/config');
const { LeagueOfButtplug } = require('../src/core');
const { startFakeIntiface } = require('./fake-intiface');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('core: game events reach the toy, stop silences it, tests work while stopped', async () => {
  const fake = await startFakeIntiface();
  const store = new ConfigStore(fs.mkdtempSync(path.join(os.tmpdir(), 'lob-')));
  store.update({ intifaceUrl: fake.url, autoStart: false });
  const app = new LeagueOfButtplug(store);
  await app.init();
  await wait(200);
  assert.equal(app.state().devices.length, 1);

  app.onGameEvent({ type: 'kill' }); // ignored while stopped
  await wait(100);
  assert.equal(app.engine.effects.length, 0);

  app.running = true; app.engine.paused = false; // started, without polling League
  app.onGameEvent({ type: 'kill' });
  await wait(120);
  assert.ok(fake.outputs.at(-1).Command.Vibrate.Value > 5, 'kill vibrates');

  app.onHealth({ fraction: 0.1 });
  assert.equal(app.engine.heartbeat, store.value.lowHealth.amount);
  app.onHealth({ fraction: 0.9 });
  assert.equal(app.engine.heartbeat, 0);

  await app.stop();
  await wait(120);
  assert.equal(app.engine.level(), 0);
  assert.ok(fake.stops.length >= 1);

  app.test('death');
  assert.ok(app.engine.level() > 0, 'test fires while stopped');

  await app.shutdown();
  await fake.close();
});
