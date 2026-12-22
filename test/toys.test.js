// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startFakeIntiface } = require('./fake-intiface');
const { ToyManager } = require('../src/toys');
const { DEFAULTS } = require('../src/config');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('connects to Intiface, finds the toy and sends vibrate levels in its own step range', async () => {
  const fake = await startFakeIntiface();
  const cfg = { ...DEFAULTS, intifaceUrl: fake.url };
  const toys = new ToyManager(() => cfg);
  assert.equal(await toys.connect(), true);
  await wait(100);
  const devs = toys.describeDevices();
  assert.equal(devs.length, 1);
  assert.deepEqual(devs[0].outputs, ['Vibrate']);

  toys.setLevel(0.5);
  await wait(100);
  assert.equal(fake.outputs.at(-1).Command.Vibrate.Value, 10); // 50% of a 0..20 motor

  toys.setLevel(0.505); // tiny change is skipped
  await wait(50);
  const n = fake.outputs.length;
  toys.setLevel(0);
  await wait(50);
  assert.equal(fake.outputs.length, n + 1);
  assert.equal(fake.outputs.at(-1).Command.Vibrate.Value, 0);

  await toys.shutdown();
  assert.ok(fake.stops.length >= 1, 'stop-all sent on shutdown');
  await fake.close();
});

test('retries quietly when Intiface is not running', async () => {
  const cfg = { ...DEFAULTS, intifaceUrl: 'ws://127.0.0.1:1' };
  const toys = new ToyManager(() => cfg);
  assert.equal(await toys.connect(), false);
  assert.equal(toys.connected, false);
  await toys.shutdown();
});

test('drives suction (Constrict) too, rate-limited, and stops it', async () => {
  const fake = await startFakeIntiface(0, { suction: true });
  const cfg = { ...DEFAULTS, intifaceUrl: fake.url };
  const toys = new ToyManager(() => cfg);
  await toys.connect();
  await wait(100);
  assert.deepEqual(toys.describeDevices()[0].outputs, ['Vibrate', 'Suction']);
  const suction = () => fake.outputs.filter((o) => o.Command.Constrict);
  toys.setLevel(1);
  await wait(50);
  assert.equal(suction().at(-1).Command.Constrict.Value, 5);
  toys.setLevel(0.6); // within 500 ms: vibrate updates, suction waits
  await wait(50);
  assert.equal(suction().length, 1);
  await wait(500);
  toys.setLevel(0.6); // limit passed: suction catches up
  await wait(50);
  assert.equal(suction().at(-1).Command.Constrict.Value, 3);
  toys.setLevel(0); // zero is never delayed
  await wait(50);
  assert.equal(suction().at(-1).Command.Constrict.Value, 0);
  cfg.useSuction = false;
  toys.setLevel(0.9);
  await wait(600);
  toys.setLevel(0.95);
  await wait(50);
  assert.equal(suction().at(-1).Command.Constrict.Value, 0, 'suction off in settings');
  await toys.shutdown();
  await fake.close();
});
