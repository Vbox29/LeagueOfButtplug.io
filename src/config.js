// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// Settings, saved as config.json. The desktop app keeps it in the user's app-data folder.

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  intifaceUrl: 'ws://127.0.0.1:12345',
  leagueUrl: 'https://127.0.0.1:2999',
  pollMs: 250,
  autoStart: true, // start reacting as soon as the app opens

  baseIntensity: 0.0, // always-on level while a game is running
  maxIntensity: 1.0, // hard cap on what is sent to the toy
  useVibrate: true,
  useRotate: true,
  useOscillate: true,
  useSuction: true, // Constrict / Inflate outputs (suction, air pumps)

  // Taking damage: strength = scale * (share of max HP lost). Losing 25% HP at 2.0 = 50%.
  damage: { enabled: true, scale: 2.0, minFraction: 0.01, durationMs: 1500, pattern: 'fade' },

  // While your HP is under the threshold, a heartbeat plays on top of everything else.
  lowHealth: { enabled: true, threshold: 0.3, amount: 0.25 },

  // Triggers. amount 0..1, durationMs, pattern: fade | hold | pulse | wave | ramp | silence
  events: {
    kill: { enabled: true, amount: 0.5, durationMs: 4000, pattern: 'fade' },
    assist: { enabled: true, amount: 0.3, durationMs: 3000, pattern: 'fade' },
    death: { enabled: true, amount: 0.8, durationMs: 3000, pattern: 'pulse' },
    multikill: { enabled: true, amount: 0.4, durationMs: 3000, pattern: 'pulse' },
    firstBlood: { enabled: true, amount: 0.5, durationMs: 4000, pattern: 'wave' },
    ace: { enabled: true, amount: 0.6, durationMs: 6000, pattern: 'wave' },
    teamDragon: { enabled: true, amount: 0.3, durationMs: 3000, pattern: 'fade' },
    teamBaron: { enabled: true, amount: 0.5, durationMs: 6000, pattern: 'wave' },
    teamTurret: { enabled: true, amount: 0.25, durationMs: 2000, pattern: 'fade' },
    spellCast: { enabled: true, amount: 0.25, durationMs: 600, pattern: 'fade' },
    gold: { enabled: true, amount: 0.15, durationMs: 500, pattern: 'fade' },
    victory: { enabled: true, amount: 1.0, durationMs: 10000, pattern: 'wave' },
    defeat: { enabled: false, amount: 0.5, durationMs: 3000, pattern: 'silence' },
  },
};

function isObj(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

// Deep-merge user settings onto defaults, keeping only known keys with matching types.
function merge(defaults, user) {
  const out = {};
  for (const [k, dv] of Object.entries(defaults)) {
    const uv = isObj(user) ? user[k] : undefined;
    if (isObj(dv)) out[k] = merge(dv, uv);
    else if (uv !== undefined && typeof uv === typeof dv) out[k] = uv;
    else out[k] = dv;
  }
  return out;
}

class ConfigStore {
  constructor(dir) {
    this.file = path.join(dir, 'config.json');
    this.value = this.load();
  }

  load() {
    let user = {};
    try {
      user = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn(`[config] Could not read ${this.file}: ${e.message}. Using defaults.`);
    }
    const cfg = merge(DEFAULTS, user);
    this.value = cfg;
    this.save();
    return cfg;
  }

  // Apply a partial update (any depth) and save.
  update(patch) {
    this.value = merge(DEFAULTS, deepAssign(structuredClone(this.value), patch || {}));
    this.save();
    return this.value;
  }

  reset() {
    this.value = structuredClone(DEFAULTS);
    this.save();
    return this.value;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.value, null, 2));
    } catch (e) {
      console.warn(`[config] Could not save ${this.file}: ${e.message}`);
    }
  }
}

function deepAssign(a, b) {
  for (const [k, v] of Object.entries(b)) {
    if (isObj(v)) a[k] = deepAssign(isObj(a[k]) ? a[k] : {}, v);
    else a[k] = v;
  }
  return a;
}

module.exports = { DEFAULTS, ConfigStore, merge };
