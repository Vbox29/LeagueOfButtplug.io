// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
import { withDefaults } from './lib/config.mjs';
import { buildFunscript, measure, scriptName, SAMPLE_MS } from './lib/funscript.mjs';

const RATE = 8000; // plenty for loudness, and keeps long videos small in memory
const MAX_BYTES = 2 ** 31 - 1; // Chrome can't read a bigger file into memory
const $ = (id) => document.getElementById(id);
const stored = withDefaults((await chrome.storage.local.get('config')).config);
const cfg = { ...stored, style: 'vibration' };
const items = [];
const time = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

// ---------- settings (only for this page) ----------
for (const input of document.querySelectorAll('[type=radio]')) {
  input.checked = cfg[input.name] === input.value;
  input.addEventListener('change', () => { cfg[input.name] = input.value; rebuildAll(); });
}
for (const [id, show] of [['sensitivity', (v) => v.toFixed(2) + '×'], ['releaseMs', (v) => (v / 1000).toFixed(2) + 's']]) {
  const input = $(id);
  const out = input.nextElementSibling;
  input.value = cfg[id];
  out.value = show(cfg[id]);
  input.addEventListener('input', () => { cfg[id] = Number(input.value); out.value = show(cfg[id]); });
  input.addEventListener('change', rebuildAll);
}
function rebuildAll() {
  $('smoothRow').hidden = cfg.style === 'strokes';
  items.forEach(rebuild);
}

// ---------- scripts ----------
function addItem(name) {
  const root = Object.assign(document.createElement('div'), { className: 'item' });
  const head = Object.assign(document.createElement('div'), { className: 'itemhead' });
  const title = Object.assign(document.createElement('b'), { textContent: name, title: name });
  const button = Object.assign(document.createElement('button'), { className: 'small', textContent: 'Save funscript', disabled: true });
  const info = Object.assign(document.createElement('p'), { className: 'hint', textContent: 'Waiting…' });
  const canvas = Object.assign(document.createElement('canvas'), { hidden: true });
  head.append(title, button);
  root.append(head, info, canvas);
  $('items').prepend(root);
  const item = { name, info, canvas, button, samples: null, script: null };
  button.addEventListener('click', () => download(item));
  items.push(item);
  return item;
}

function rebuild(item) {
  if (!item.samples) return;
  item.script = buildFunscript(item.samples, cfg, item.name);
  const quiet = item.script.actions.every((a) => a.pos === item.script.actions[0].pos);
  item.info.textContent = `${time(item.samples.length * SAMPLE_MS)} long, ${item.script.actions.length} points`
    + (quiet ? '. Nothing in this sound triggers a movement. Try Volume or more sensitivity.' : '');
  item.button.disabled = quiet;
  item.canvas.hidden = false;
  draw(item);
}

function draw({ canvas, script, samples }) {
  const w = (canvas.width = canvas.clientWidth * devicePixelRatio);
  const h = (canvas.height = 70 * devicePixelRatio);
  const g = canvas.getContext('2d');
  const total = samples.length * SAMPLE_MS;
  g.beginPath();
  for (const { at, pos } of script.actions) g.lineTo((at / total) * w, h - 2 - (pos / 100) * (h - 4));
  g.strokeStyle = '#0ac8b9';
  g.lineWidth = devicePixelRatio;
  g.stroke();
}
addEventListener('resize', () => items.filter((i) => i.script).forEach(draw));

function download(item) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(item.script)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: scriptName(item.name) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- sources ----------
async function readFile(file, item) {
  if (file.size > MAX_BYTES) throw new Error('This file is over 2 GB, too big to read at once. Play it in a tab and use "Record this sound" instead.');
  item.info.textContent = 'Reading the sound…';
  const bytes = await file.arrayBuffer();
  let audio;
  try {
    audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  } catch {
    throw new Error("Chrome can't read the sound in this file, or it has none. Play it in a tab and use \"Record this sound\" instead.");
  }
  const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, c) => audio.getChannelData(c));
  return measure(channels, RATE, async (p) => {
    item.info.textContent = `Listening… ${Math.round(p * 100)}%`;
    await new Promise((r) => setTimeout(r));
  });
}

let queue = Promise.resolve(); // one file at a time, they can be large
function addFiles(files) {
  for (const file of files) {
    const item = addItem(file.name.replace(/\.[^.]+$/, ''));
    queue = queue.then(async () => {
      try {
        item.samples = await readFile(file, item);
        rebuild(item);
      } catch (e) {
        item.info.className = 'error';
        item.info.textContent = e.message;
      }
    });
  }
}
$('files').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', () => $('drop').classList.remove('over'));
addEventListener('drop', (e) => { e.preventDefault(); $('drop').classList.remove('over'); addFiles(e.dataTransfer.files); });

if (location.search === '?recording') {
  const rec = await chrome.runtime.sendMessage({ to: 'offscreen', type: 'getRecording' }).catch(() => null);
  if (rec?.samples.length) {
    const item = addItem(rec.name);
    item.samples = rec.samples;
    rebuild(item);
  } else {
    addItem('Recording').info.textContent = 'Nothing was recorded. Make sure the video is playing with sound.';
  }
}
