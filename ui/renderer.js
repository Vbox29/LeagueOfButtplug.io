// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
/* global lob */
// League Of Buttplug window. Talks to the main process only through window.lob (preload.js).

const $ = (id) => document.getElementById(id);
let cfg = null;
let meta = null;
let selected = null;
let lastState = null;

// ---------- helpers ----------
const pct = (v) => Math.round(v * 100) + '%';
const secs = (ms) => (ms / 1000).toFixed(ms % 1000 === 0 ? 0 : ms % 500 === 0 ? 1 : 2) + 's';
function getPath(o, k) { return k.split('.').reduce((a, p) => a && a[p], o); }
function patchFor(k, v) {
  const parts = k.split('.'); const out = {}; let o = out;
  parts.slice(0, -1).forEach((p) => { o = o[p] = {}; });
  o[parts.at(-1)] = v; return out;
}
let saveTimer = null; let pending = {};
function deepAssign(a, b) { for (const [k, v] of Object.entries(b)) { if (v && typeof v === 'object') { a[k] = a[k] || {}; deepAssign(a[k], v); } else a[k] = v; } return a; }
function save(patch) {
  deepAssign(cfg, structuredClone(patch)); // update the view right away
  deepAssign(pending, patch);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => { saveTimer = null; const p = pending; pending = {}; cfg = await lob.updateConfig(p); }, 200);
}
// Make sure slider changes are saved before a test fires.
async function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer); saveTimer = null;
  const p = pending; pending = {};
  cfg = await lob.updateConfig(p);
}
async function testTrigger(k) { await flushSave(); return lob.test(k); }
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

// Same math as src/intensity.js, for the preview curve.
function patternValue(pattern, amount, t, d) {
  const p = d > 0 ? t / d : 1;
  switch (pattern) {
    case 'hold': return amount;
    case 'pulse': return Math.floor(t / 250) % 2 === 0 ? amount : 0;
    case 'wave': return amount * (0.5 - 0.5 * Math.cos((t / 1000) * 2 * Math.PI));
    case 'ramp': return amount * Math.min(1, p * 1.25);
    case 'silence': return 0;
    default: return amount * (1 - p);
  }
}

// ---------- triggers table ----------
function triggerKeys() { return [...Object.keys(meta.triggers), 'lowHealth']; }
function triggerLabel(k) { return k === 'lowHealth' ? 'Low health heartbeat' : meta.triggers[k]; }
function triggerCfg(k) { return k === 'damage' ? cfg.damage : k === 'lowHealth' ? cfg.lowHealth : cfg.events[k]; }
function cfgPrefix(k) { return k === 'damage' ? 'damage' : k === 'lowHealth' ? 'lowHealth' : 'events.' + k; }
function effectText(k) {
  const t = triggerCfg(k);
  if (k === 'lowHealth') return `${pct(t.amount)} under ${pct(t.threshold)} HP`;
  if (k === 'damage') return `x${t.scale.toFixed(1)}, ${secs(t.durationMs)} ${t.pattern}`;
  if (t.pattern === 'silence') return `silence, ${secs(t.durationMs)}`;
  return `${pct(t.amount)}, ${secs(t.durationMs)} ${t.pattern}`;
}

function renderTriggers() {
  const box = $('triggers'); box.textContent = '';
  for (const k of triggerKeys()) {
    const t = triggerCfg(k);
    const row = el('div', 'row trig' + (t.enabled ? '' : ' off') + (selected === k ? ' sel' : ''));
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = t.enabled;
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => { save(patchFor(cfgPrefix(k) + '.enabled', cb.checked)); renderTriggers(); });
    const play = el('button', 'play', '▶'); play.title = 'Test';
    if (k === 'lowHealth') play.style.visibility = 'hidden';
    play.addEventListener('click', (e) => { e.stopPropagation(); testTrigger(k); });
    row.append(cb, el('span', '', triggerLabel(k)), el('span', 'fx', effectText(k)), play);
    row.addEventListener('click', () => select(k));
    box.appendChild(row);
  }
}

// ---------- editor ----------
function select(k) {
  selected = selected === k ? null : k;
  renderTriggers();
  $('editor').classList.toggle('hidden', !selected);
  if (selected) fillEditor();
}

function fillEditor() {
  const k = selected; const t = triggerCfg(k);
  $('edName').textContent = triggerLabel(k);
  const isDamage = k === 'damage'; const isLow = k === 'lowHealth';
  $('edAmountLabel').textContent = isDamage ? 'Strength per HP' : 'Strength';
  const a = $('edAmount');
  a.max = isDamage ? 5 : 1; a.step = isDamage ? 0.1 : 0.05;
  a.value = isDamage ? t.scale : t.amount;
  $('edDuration').parentElement.classList.toggle('hidden', isLow);
  $('edPatternRow').classList.toggle('hidden', isLow);
  $('edMinRow').classList.toggle('hidden', !isDamage);
  $('edThreshRow').classList.toggle('hidden', !isLow);
  if (!isLow) { $('edDuration').value = t.durationMs / 1000; $('edPattern').value = t.pattern; }
  if (isDamage) $('edMin').value = t.minFraction;
  if (isLow) $('edThresh').value = t.threshold;
  a.disabled = !isLow && t.pattern === 'silence';
  updateEditorLabels();
}

function updateEditorLabels() {
  const k = selected; if (!k) return; const t = triggerCfg(k);
  $('edAmountVal').textContent = k === 'damage' ? 'x' + t.scale.toFixed(1) : pct(t.amount);
  if (k !== 'lowHealth') $('edDurationVal').textContent = secs(t.durationMs);
  if (k === 'damage') $('edMinVal').textContent = pct(t.minFraction);
  if (k === 'lowHealth') $('edThreshVal').textContent = pct(t.threshold);
  drawPreview();
}

function drawPreview() {
  const c = $('edPreview'); const k = selected; if (!k) return;
  const t = triggerCfg(k);
  const w = c.width = c.clientWidth * devicePixelRatio; const h = c.height = 36 * devicePixelRatio;
  const g = c.getContext('2d'); g.clearRect(0, 0, w, h);
  g.strokeStyle = '#c8aa6e'; g.lineWidth = 1.5 * devicePixelRatio; g.beginPath();
  const amount = k === 'damage' ? Math.min(1, t.scale * 0.25) : t.amount; // damage preview = a 25% HP hit
  const d = k === 'lowHealth' ? 2000 : t.durationMs;
  for (let x = 0; x <= w; x++) {
    const tm = (x / w) * d;
    const v = k === 'lowHealth' ? (tm % 1000 < 120 ? amount : tm % 1000 >= 250 && tm % 1000 < 370 ? amount * 0.7 : 0) : patternValue(t.pattern, amount, tm, d);
    const y = h - 2 - v * (h - 4);
    x ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
}

function bindEditor() {
  for (const p of meta.patterns) { const o = el('option', '', p); o.value = p; $('edPattern').appendChild(o); }
  $('edAmount').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    save(patchFor(cfgPrefix(selected) + (selected === 'damage' ? '.scale' : '.amount'), v));
    updateEditorLabels(); renderTriggers();
  });
  $('edDuration').addEventListener('input', (e) => {
    save(patchFor(cfgPrefix(selected) + '.durationMs', Math.round(Number(e.target.value) * 1000)));
    updateEditorLabels(); renderTriggers();
  });
  $('edPattern').addEventListener('change', (e) => {
    save(patchFor(cfgPrefix(selected) + '.pattern', e.target.value));
    fillEditor(); renderTriggers();
  });
  $('edMin').addEventListener('input', (e) => { save({ damage: { minFraction: Number(e.target.value) } }); updateEditorLabels(); });
  $('edThresh').addEventListener('input', (e) => { save({ lowHealth: { threshold: Number(e.target.value) } }); updateEditorLabels(); renderTriggers(); });
  $('edClose').addEventListener('click', () => select(selected));
}

// ---------- settings dialog ----------
function fmtSetting(k, v) { return typeof v === 'number' ? pct(v) : ''; }
function bindSettings() {
  document.querySelectorAll('#settings [data-k]').forEach((inp) => {
    const k = inp.dataset.k;
    const num = inp.nextElementSibling?.classList.contains('num') ? inp.nextElementSibling : null;
    const ev = inp.type === 'range' ? 'input' : 'change';
    inp.addEventListener(ev, () => {
      const v = inp.type === 'checkbox' ? inp.checked : inp.type === 'text' ? inp.value.trim() : Number(inp.value);
      if (num) num.textContent = fmtSetting(k, v);
      save(patchFor(k, v));
    });
  });
  $('resetDefaults').addEventListener('click', async () => { cfg = await lob.resetConfig(); fillSettings(); renderTriggers(); if (selected) fillEditor(); });
  $('settingsClose').addEventListener('click', () => $('settings').classList.add('hidden'));
}
function fillSettings() {
  document.querySelectorAll('#settings [data-k]').forEach((inp) => {
    const v = getPath(cfg, inp.dataset.k);
    if (inp.type === 'checkbox') inp.checked = v; else inp.value = v;
    const num = inp.nextElementSibling?.classList.contains('num') ? inp.nextElementSibling : null;
    if (num) num.textContent = fmtSetting(inp.dataset.k, v);
  });
  $('cfgPath').textContent = 'Saved in ' + meta.configPath;
}

// ---------- live state ----------
function render(s) {
  lastState = s;
  $('mStart').disabled = s.running; $('mStop').disabled = !s.running;
  $('runBadge').textContent = s.running ? (s.simulate ? 'Simulating' : 'Active') : 'Stopped';
  $('runBadge').classList.toggle('on', s.running);
  $('simToggle').checked = s.simulate;
  $('sRun').textContent = s.running ? 'Running' : 'Stopped';
  $('sRun').className = s.running ? 'ok' : '';

  const league = $('sLeague');
  league.textContent = s.simulate ? 'League: simulation' : s.inGame ? 'League: in game' : s.running ? 'League: waiting for game' : 'League: idle';
  league.className = s.inGame || s.simulate ? 'ok' : '';
  const inti = $('sIntiface');
  inti.textContent = s.intiface.connected ? 'Intiface: connected' : 'Intiface: not connected';
  inti.className = s.intiface.connected ? 'ok' : 'bad';
  inti.title = s.intiface.connected ? s.intiface.url : (s.intiface.error || 'Open Intiface Central and press Start Server');

  $('champName').textContent = s.inGame ? (s.champion || 'In game') : s.simulate ? 'Simulation' : 'Waiting for a game';
  const hp = s.health;
  $('hpFill').style.width = hp == null ? '0' : pct(hp);
  const low = hp != null && cfg.lowHealth.enabled && hp > 0 && hp < cfg.lowHealth.threshold;
  $('hpFill').parentElement.classList.toggle('low', low);
  $('heart').classList.toggle('beat', low && s.running);

  const dev = $('devices'); dev.textContent = '';
  if (!s.devices.length) dev.appendChild(el('div', 'empty', s.intiface.connected ? 'No toys yet. Turn yours on and scan in Intiface Central.' : 'Not connected to Intiface Central.'));
  for (const d of s.devices) {
    const row = el('div', 'row dev');
    row.append(el('span', '', d.name), el('span', d.outputs.length ? 'fx' : 'muted', d.outputs.length ? `${d.outputs.join(', ')}  ${pct(d.level)}` : 'not supported'));
    dev.appendChild(row);
  }
  $('levelNum').textContent = pct(s.level);
  drawGraph(s.history);
}

function drawGraph(hist) {
  const c = $('graph');
  const w = c.width = c.clientWidth * devicePixelRatio; const h = c.height = 70 * devicePixelRatio;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#13233a'; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) { const y = (h * i) / 4; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  const max = cfg.maxIntensity;
  if (max < 1) { g.strokeStyle = '#463714'; g.setLineDash([4, 4]); const y = h - max * h; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.setLineDash([]); }
  if (!hist.length) return;
  const n = 200; const step = w / (n - 1); const off = n - hist.length;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(10,200,185,0.45)'); grad.addColorStop(1, 'rgba(10,200,185,0.02)');
  g.beginPath(); g.moveTo(off * step, h);
  hist.forEach((v, i) => g.lineTo((off + i) * step, h - v * (h - 2)));
  g.lineTo(w, h); g.closePath(); g.fillStyle = grad; g.fill();
  g.beginPath();
  hist.forEach((v, i) => { const x = (off + i) * step; const y = h - v * (h - 2); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.strokeStyle = '#0ac8b9'; g.lineWidth = 1.5 * devicePixelRatio; g.stroke();
}

// ---------- menus ----------
function bindMenus() {
  $('mStart').addEventListener('click', () => lob.start());
  $('mStop').addEventListener('click', () => lob.stop());
  $('mSettings').addEventListener('click', () => { fillSettings(); $('settings').classList.remove('hidden'); });
  $('mAbout').addEventListener('click', () => $('about').classList.remove('hidden'));
  $('aboutClose').addEventListener('click', () => $('about').classList.add('hidden'));
  const menu = $('extrasMenu');
  $('mExtras').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.classList.remove('open'); });
  $('simToggle').addEventListener('change', (e) => lob.simulate(e.target.checked));
  $('mRescan').addEventListener('click', () => { lob.rescan(); menu.classList.remove('open'); });
  $('mTestAll').addEventListener('click', async () => {
    menu.classList.remove('open');
    for (const k of Object.keys(meta.triggers)) { await testTrigger(k); await new Promise((r) => setTimeout(r, 1500)); }
  });
  document.querySelectorAll('[data-ext]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); lob.open(a.href); }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('settings').classList.add('hidden'); $('about').classList.add('hidden'); menu.classList.remove('open'); }
  });
  window.addEventListener('resize', () => { if (lastState) drawGraph(lastState.history); drawPreview(); });
}

(async function init() {
  meta = await lob.init();
  cfg = meta.config;
  $('aboutVersion').textContent = 'Version ' + meta.version;
  renderTriggers();
  bindEditor();
  bindSettings();
  bindMenus();
  render(meta.state);
  lob.onState(render);
})();
