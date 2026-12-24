// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startFakeIntiface } = require('./fake-intiface');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function load(over = {}) {
  const { DEFAULTS } = await import('../extension/lib/config.mjs');
  const { Analyzer } = await import('../extension/lib/analyzer.mjs');
  const cfg = { ...DEFAULTS, ...over };
  return { cfg, a: new Analyzer(() => cfg) };
}
const run = (a, rms, bass, ms) => { let v = 0; for (let t = 0; t < ms; t += 40) v = a.step(rms, bass, 40); return v; };

test('volume mode follows the sound, respects the cap and really stops on silence', async () => {
  const { a } = await load({ maxIntensity: 0.6 });
  assert.equal(run(a, 0, 0, 500), 0);
  const loud = run(a, 0.3, 0, 500);
  assert.ok(loud > 0.55 && loud <= 0.6, `loud ${loud}`);
  const quiet = run(a, 0.1, 0, 1000);
  assert.ok(quiet > 0 && quiet < loud / 2, `quiet ${quiet}`);
  assert.equal(run(a, 0.001, 0, 2000), 0);
});

test('auto level lifts a quiet video; without it the same sound stays weak', async () => {
  const on = await load();
  const off = await load({ autoLevel: false });
  assert.ok(run(on.a, 0.05, 0, 500) > 0.6);
  assert.ok(run(off.a, 0.05, 0, 500) < 0.1);
});

test('bass mode ignores sound without bass', async () => {
  const { a } = await load({ mode: 'bass' });
  assert.equal(run(a, 0.4, 0.001, 500), 0);
  assert.ok(run(a, 0.4, 0.3, 500) > 0.5);
});

test('beat mode pulses once per kick and fades under a constant hum', async () => {
  const { a } = await load({ mode: 'beat', releaseMs: 100 });
  let pulses = 0;
  let prev = 0;
  for (let t = 0; t < 5000; t += 40) { // a 100 ms kick every 500 ms
    const v = a.step(0.3, t % 500 < 100 ? 0.3 : 0.02, 40);
    if (v > prev + 0.2) pulses++;
    prev = v;
  }
  assert.ok(pulses >= 9 && pulses <= 11, `pulses ${pulses}`);
  assert.equal(run(a, 0.3, 0.3, 4000), 0);
});

test('extension toy client connects, limits its update rate, stops, and disconnects', async () => {
  const { Toys } = await import('../extension/lib/toys.mjs');
  const fake = await startFakeIntiface();
  const { cfg } = await load({ url: fake.url });
  const toys = new Toys(() => cfg);
  await toys.connect();
  await wait(100);
  assert.deepEqual(toys.list(), [{ name: 'Fake Kaipro', usable: true }]);

  toys.setLevel(0.5);
  await wait(20);
  assert.equal(fake.outputs.at(-1).Command.Vibrate.Value, 10);
  await toys.setLevel(0.9); // too soon after the last one
  assert.equal(fake.outputs.length, 1);
  await toys.setLevel(0); // zero is never held back
  await wait(20);
  assert.equal(fake.outputs.at(-1).Command.Vibrate.Value, 0);

  await toys.stop();
  assert.equal(fake.stops.length, 1);
  await toys.disconnect();
  assert.equal(toys.status, 'off');
  await fake.close();
});

const kicks = (ms) => Array.from({ length: ms / 40 }, (_, i) => ((i * 40) % 500 < 100 ? [0.3, 0.3] : [0.02, 0.01]));

test('funscripts are valid: whole numbers in range, in time order, ending at rest', async () => {
  const { buildFunscript } = await import('../extension/lib/funscript.mjs');
  const { cfg } = await load();
  for (const style of ['vibration', 'strokes']) {
    for (const mode of ['volume', 'bass', 'beat']) {
      const { actions } = buildFunscript(kicks(20000), { ...cfg, style, mode }, 'x');
      assert.ok(actions.length > 30, `${style} ${mode}: ${actions.length}`);
      actions.forEach((a, i) => {
        assert.ok(Number.isInteger(a.at) && Number.isInteger(a.pos) && a.pos >= 0 && a.pos <= 100);
        if (i) assert.ok(a.at > actions[i - 1].at);
      });
      if (style === 'vibration') assert.equal(actions.at(-1).pos, 0);
    }
  }
  const silent = buildFunscript(Array(100).fill([0, 0]), { ...cfg, style: 'vibration' });
  assert.ok(silent.actions.every((a) => a.pos === 0));
});

test('stroke scripts change direction on every beat', async () => {
  const { buildFunscript } = await import('../extension/lib/funscript.mjs');
  const { cfg } = await load();
  const { actions } = buildFunscript(kicks(10000), { ...cfg, style: 'strokes', mode: 'beat' });
  const moves = actions.slice(1);
  assert.ok(moves.length >= 18 && moves.length <= 20, `moves ${moves.length}`);
  moves.forEach((a, i) => { if (i) assert.ok((a.pos > 50) !== (moves[i - 1].pos > 50)); });
});

test('a recording follows the video through pauses, skips and speed changes', async () => {
  const { Recorder } = await import('../extension/lib/recorder.mjs');
  let now = 0;
  const r = new Recorder('v', () => now);
  const clock = (t, playing = true, rate = 1) => r.setClock({ t, at: now, rate, playing, size: 100 });
  const play = (ms, v) => { for (let i = 0; i < ms; i += 40) { now += 40; r.add(v, 0, 40); } };
  clock(0); play(1000, 0.1);
  clock(1000, false); play(5000, 0.9); // paused: ignored
  clock(3000); play(1000, 0.2); // skipped ahead
  clock(4000, true, 2); play(1000, 0.3); // double speed
  const { samples } = r.export();
  assert.equal(samples.length, 6000 / 40);
  assert.equal(samples[10][0], 0.1);
  assert.equal(samples[50][0], 0); // the skipped part
  assert.equal(samples[80][0], 0.2);
  assert.ok(samples.slice(100).every((s) => s[0] === 0.3));
});

test('script file names keep the video name and drop illegal characters', async () => {
  const { scriptName } = await import('../extension/lib/funscript.mjs');
  assert.equal(scriptName('My video: part 1/2'), 'My video part 1 2.funscript');
  assert.equal(scriptName('???'), 'recording.funscript');
});
