// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
import { withDefaults } from './lib/config.mjs';

const $ = (id) => document.getElementById(id);
const cfg = withDefaults((await chrome.storage.local.get('config')).config);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const toBackground = (msg) => chrome.runtime.sendMessage({ to: 'background', ...msg });
const toWorker = (type, extra) => chrome.runtime.sendMessage({ to: 'offscreen', type, ...extra }).catch(() => {});

let state = { running: false, label: '', error: '', toyStatus: 'off', toys: [], recording: false, recordedMs: 0, videoFound: false, heard: 0, level: 0 };
let localError = '';

function save() {
  chrome.storage.local.set({ config: cfg });
  toWorker('config', { config: cfg });
}

// ---------- settings ----------
const pct = (v) => Math.round(v * 100) + '%';
const time = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const format = {
  maxIntensity: pct,
  sensitivity: (v) => v.toFixed(2) + '×',
  releaseMs: (v) => (v / 1000).toFixed(2) + 's',
  gate: (v) => (v * 100).toFixed(1) + '%',
};
for (const input of document.querySelectorAll('[data-k]')) {
  const k = input.dataset.k;
  const isCheck = input.type === 'checkbox';
  const show = () => { if (!isCheck) input.nextElementSibling.value = format[k](cfg[k]); };
  if (isCheck) input.checked = cfg[k]; else input.value = cfg[k];
  show();
  input.addEventListener('input', () => { cfg[k] = isCheck ? input.checked : Number(input.value); show(); save(); });
}
for (const input of document.querySelectorAll('[type=radio]')) {
  input.checked = cfg[input.name] === input.value;
  input.addEventListener('change', () => { cfg[input.name] = input.value; localError = ''; save(); render(); });
}
function setUrl(value) {
  const url = value.trim();
  const ok = /^wss?:\/\/[^\s/]+/.test(url) && URL.canParse(url);
  localError = ok ? '' : 'The server address should look like ws://127.0.0.1:12345';
  if (ok) { cfg.url = $('url').value = url; save(); }
  render();
}
$('url').value = cfg.url;
$('url').addEventListener('change', () => setUrl($('url').value));
for (const b of document.querySelectorAll('[data-url]')) b.addEventListener('click', () => setUrl(b.dataset.url));

// ---------- buttons ----------
async function startListening(record) {
  localError = '';
  const label = cfg.source === 'tab' ? tab?.title || 'this tab' : 'your whole computer';
  const res = await toBackground({ type: 'start', source: cfg.source, tabId: tab?.id, label, record });
  if (res?.error) {
    localError = /cannot be captured|not been invoked|chrome pages/i.test(res.error)
      ? "Chrome doesn't let extensions listen to this page. Open the tab with your video or music and try again."
      : res.error;
    render();
  }
}
$('toggle').addEventListener('click', () => (state.running ? toWorker('stop') : startListening(false)));
$('record').addEventListener('click', async () => {
  if (state.recording) {
    await toWorker('stopRecording');
    openMaker('?recording');
    return;
  }
  // Always (re)start, so the recording is of the source that is picked now.
  if (cfg.source === 'tab') await toBackground({ type: 'followVideo', tabId: tab?.id });
  await startListening(true);
});
const openMaker = (query) => chrome.tabs.create({ url: chrome.runtime.getURL('script.html' + query) });
$('openRecording').addEventListener('click', () => openMaker('?recording'));
$('openFiles').addEventListener('click', () => openMaker(''));
$('connect').addEventListener('click', () => toWorker(state.toyStatus === 'off' ? 'connect' : 'disconnect'));
$('scan').addEventListener('click', () => toWorker('scan'));
$('test').addEventListener('click', () => toWorker('test'));

// ---------- view ----------
const TOY_STATUS = {
  off: ['Toy: not connected', ''],
  connecting: ['Connecting…', ''],
  on: ['Connected', 'ok'],
  retrying: ["Can't reach the server, retrying", 'bad'],
};
let shownToys = '';

function render() {
  const { running, toyStatus } = state;
  $('badge').textContent = running ? 'Listening' : 'Stopped';
  $('badge').classList.toggle('on', running);
  $('toggle').textContent = running ? 'Stop' : 'Start';
  $('toggle').classList.toggle('stop', running);
  $('hint').textContent = running
    ? `Listening to ${state.label}`
    : cfg.source === 'tab'
      ? 'Reacts to the tab you have open now.'
      : 'Pick "Entire screen" and turn on system audio. The picture is never used.';
  const err = localError || state.error;
  $('error').textContent = err;
  $('error').hidden = !err;
  $('levelNum').textContent = pct(state.level);

  const { recording, recordedMs, videoFound } = state;
  $('record').textContent = recording ? 'Stop and make script' : 'Record this sound';
  $('record').classList.toggle('rec', recording);
  $('recordHint').textContent = !recording
    ? 'Records while a video plays, then turns its sound into a script.'
    : `Recording, ${time(recordedMs)}. ` + (videoFound
      ? 'Lined up with the video, so you can pause or skip.'
      : "Can't see a video player, so timing starts from when you pressed record.");
  $('openRecording').hidden = recording || !recordedMs;
  $('openRecording').textContent = `Open last recording (${time(recordedMs)})`;

  const [text, cls] = TOY_STATUS[toyStatus];
  $('toyStatus').textContent = text;
  $('toyStatus').className = cls;
  $('connect').textContent = toyStatus === 'off' ? 'Connect' : 'Disconnect';
  $('toyButtons').hidden = toyStatus !== 'on';
  $('test').disabled = !state.toys.some((t) => t.usable);

  const key = toyStatus + JSON.stringify(state.toys);
  if (key === shownToys) return;
  shownToys = key;
  const item = (name, muted) => Object.assign(document.createElement('li'), { textContent: name, className: muted ? 'muted' : '' });
  const rows = state.toys.map((t) => item(t.usable ? t.name : `${t.name} (nothing here can drive it)`, !t.usable));
  if (toyStatus === 'on' && !rows.length) rows.push(item('No toys yet. Turn yours on and scan.', true));
  if (toyStatus === 'retrying') rows.push(item('Open Intiface Central and press Start Server.', true));
  $('toys').replaceChildren(...rows);
}

const canvas = $('graph');
const history = [];
function draw() {
  const dpr = devicePixelRatio;
  const w = (canvas.width = canvas.clientWidth * dpr);
  const h = (canvas.height = 70 * dpr);
  const g = canvas.getContext('2d');
  const N = 120;
  const line = (key, color, gain) => {
    g.beginPath();
    history.forEach((p, i) => g.lineTo(((i + N - history.length) / (N - 1)) * w, h - 2 * dpr - Math.min(1, p[key] * gain) * (h - 4 * dpr)));
    g.strokeStyle = color;
    g.lineWidth = 1.5 * dpr;
    g.stroke();
  };
  line('heard', '#c8aa6e', 2.5);
  line('level', '#0ac8b9', 1);
}

render();
draw();
await toBackground({ type: 'open' });
const port = chrome.runtime.connect({ name: 'popup' });
port.onMessage.addListener((msg) => {
  state = msg;
  if (state.running) {
    history.push({ heard: msg.heard, level: msg.level });
    if (history.length > 120) history.shift();
    draw();
  }
  render();
});
