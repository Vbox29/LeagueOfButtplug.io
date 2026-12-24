// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Hidden page that does the work: captures the sound, measures it and drives the toy.
// It keeps running after the popup closes. Offscreen pages only get chrome.runtime, so the
// settings come from the service worker and the popup.

import { Analyzer } from './lib/analyzer.mjs';
import { Toys } from './lib/toys.mjs';
import { Recorder } from './lib/recorder.mjs';
import { withDefaults } from './lib/config.mjs';

const ports = new Set(); // open popups
let cfg = withDefaults(await chrome.runtime.sendMessage({ to: 'background', type: 'getConfig' }));
let capture = null; // { ctx, stream, label }
let starting = 0; // bumped by every start and stop, so a stop also cancels a start in progress
let error = '';
let testUntil = 0;
let recorder = null; // the current or last funscript recording
let recording = false;
let live = { heard: 0, level: 0 };

const analyzer = new Analyzer(() => cfg);
const toys = new Toys(() => cfg, push);

function push() {
  const msg = { running: !!capture, label: capture?.label ?? '', error, toyStatus: toys.status, toys: toys.list(), recording, recordedMs: recorder?.durationMs ?? 0, videoFound: recorder?.hasVideo ?? false, ...live };
  for (const p of ports) p.postMessage(msg);
}

function badge() {
  chrome.runtime.sendMessage({ to: 'background', type: 'badge', on: !!capture }).catch(() => {});
}

function openStream(source, streamId) {
  if (source === 'computer') {
    // Chrome only offers computer sound together with a screen, so ask for both and ignore the picture.
    return navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'monitor', frameRate: 1 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include',
    });
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } },
  });
}

async function start({ source, streamId, label, record: alsoRecord }) {
  await stop();
  const mine = ++starting;
  error = '';
  toys.connect();
  let stream;
  let ctx;
  try {
    stream = await openStream(source, streamId);
    if (mine !== starting) throw null;
    const [track] = stream.getAudioTracks();
    if (!track) throw new Error('No sound was shared. Pick "Entire screen" and turn on "Also share system audio".');

    ctx = new AudioContext();
    await ctx.audioWorklet.addModule('meter-worklet.js');
    await ctx.resume();
    if (mine !== starting) throw null;

    const input = ctx.createMediaStreamSource(new MediaStream([track]));
    if (source === 'tab') input.connect(ctx.destination); // capturing mutes the tab, so play it back
    const meter = new AudioWorkletNode(ctx, 'meter', { numberOfInputs: 2, numberOfOutputs: 0 });
    const bass = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 150 });
    const bass2 = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 150 });
    input.connect(meter, 0, 0);
    input.connect(bass).connect(bass2).connect(meter, 0, 1);

    analyzer.reset();
    capture = { ctx, stream, label };
    const mineCapture = capture;
    meter.port.onmessage = ({ data }) => { if (capture === mineCapture) onSound(data); };
    if (alsoRecord) record();
    // The tab was closed or the user pressed Chrome's "Stop sharing".
    for (const t of stream.getTracks()) t.addEventListener('ended', () => { if (capture === mineCapture) stop(); });
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close();
    if (e) error = e.name === 'NotAllowedError' ? 'Sound sharing was cancelled or blocked.' : e.message || String(e);
  }
  badge();
  push();
}

function onSound({ rms, bass, dt }) {
  const level = analyzer.step(rms, bass, dt);
  live = { heard: cfg.mode === 'volume' ? rms : bass, level };
  if (Date.now() >= testUntil) toys.setLevel(level);
  if (recording) recorder.add(rms, bass, dt);
  push();
}

async function stop() {
  starting++;
  recording = false;
  testUntil = 0;
  const old = capture;
  capture = null;
  live = { heard: 0, level: 0 };
  old?.stream.getTracks().forEach((t) => t.stop());
  old?.ctx.close();
  badge();
  push();
  await toys.stop();
}

async function test() {
  const until = (testUntil = Date.now() + 1000);
  await toys.setLevel(cfg.maxIntensity / 2);
  setTimeout(() => { if (testUntil === until) { testUntil = 0; toys.stop(); } }, 1000);
}

async function setConfig(next) {
  const old = cfg;
  cfg = withDefaults(next);
  // A motion that was just switched off would otherwise keep its last level.
  if (['useVibrate', 'useRotate', 'useOscillate', 'useSuction'].some((k) => old[k] && !cfg[k])) await toys.stop();
  if (old.url !== cfg.url && toys.status !== 'off') { await toys.disconnect(); toys.connect(); }
}

function record() {
  if (!capture) return;
  recorder = new Recorder(capture.label);
  recording = true;
  push();
}

function stopRecording() {
  recording = false;
  push();
}

const actions = {
  record,
  stopRecording,
  // Sent by video-clock.js in the tab being recorded.
  clock: (m) => { if (recording) recorder.setClock(m); },
  start,
  stop,
  test,
  config: (m) => setConfig(m.config),
  connect: () => toys.connect(),
  disconnect: () => toys.disconnect(),
  scan: () => toys.scan(),
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.to !== 'offscreen') return;
  if (msg.type === 'getRecording') reply(recorder?.export() ?? null);
  else actions[msg.type]?.(msg);
});
chrome.runtime.onConnect.addListener((port) => {
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  push();
});
chrome.runtime.sendMessage({ to: 'background', type: 'ready' }).catch(() => {});
