// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// League Of Buttplug core: ties League events, the intensity engine and the toys together.
// Used by the desktop app (electron/main.js) and the headless CLI (src/cli.js).

const { EventEmitter } = require('events');
const { DEFAULTS } = require('./config');
const { IntensityEngine } = require('./intensity');
const { ToyManager } = require('./toys');
const { LeagueWatcher } = require('./league');

const TRIGGERS = {
  damage: 'Taking damage',
  spellCast: 'Casting a spell (mana/energy)',
  gold: 'Earning gold (last hits, plates)',
  kill: 'Kill',
  assist: 'Assist',
  death: 'Death',
  multikill: 'Multikill (per extra kill)',
  firstBlood: 'First blood',
  ace: 'Team ace',
  teamDragon: 'Team dragon / herald / grubs',
  teamBaron: 'Team Baron',
  teamTurret: 'Team turret / inhibitor',
  victory: 'Victory',
  defeat: 'Defeat',
};

class LeagueOfButtplug extends EventEmitter {
  constructor(store, { simulate = false } = {}) {
    super();
    this.store = store;
    this.simulate = simulate;
    const getConfig = () => this.store.value;
    this.engine = new IntensityEngine(getConfig);
    this.toys = new ToyManager(getConfig);
    this.league = new LeagueWatcher(getConfig);
    this.running = false;
    this.recent = [];
    this.health = null; // 0..1 while in game
    this.history = []; // last ~10s of levels, for the graph
    this.loop = null;
    this.simTimer = null;

    this.league.on('game', (ev) => this.onGameEvent(ev));
    this.league.on('health', (h) => this.onHealth(h));
    this.league.on('status', (s) => {
      this.engine.active = s.inGame || this.simulate;
      if (s.inGame) this.log(`Game detected${s.champion ? `: playing ${s.champion}` : ''}`);
      else {
        this.health = null;
        this.engine.reset();
        this.log('Game ended or closed');
      }
      this.emit('change');
    });
    this.toys.on('change', () => this.emit('change'));
  }

  get config() {
    return this.store.value;
  }

  log(text) {
    this.recent.unshift({ t: Date.now(), text });
    this.recent.length = Math.min(this.recent.length, 50);
    console.log(`[lob] ${text}`);
    this.emit('log', text);
  }

  async init() {
    this.loop = setInterval(() => {
      const level = this.engine.tick();
      this.toys.setLevel(level);
      this.history.push(level);
      if (this.history.length > 200) this.history.shift();
    }, 50);
    this.toys.connect();
    if (this.config.autoStart) this.start();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.engine.paused = false;
    if (this.simulate) this.startSimulation();
    else this.league.start();
    this.log(this.simulate ? 'Started (simulation: random game events)' : 'Started: waiting for a League game');
    this.emit('change');
  }

  async stop() {
    if (!this.running) return;
    this.running = false;
    this.engine.paused = true;
    this.engine.reset();
    this.league.stop();
    clearInterval(this.simTimer);
    await this.toys.stopAll();
    this.log('Stopped');
    this.emit('change');
  }

  onHealth({ fraction }) {
    this.health = fraction;
    const lh = this.config.lowHealth;
    this.engine.heartbeat = lh.enabled && fraction > 0 && fraction < lh.threshold ? lh.amount : 0;
  }

  // Turn a game event into an effect, using the user's trigger settings.
  onGameEvent(ev, { test = false } = {}) {
    if (!this.running && !test) return;
    const cfg = this.config;
    if (ev.type === 'damage') {
      const d = cfg.damage;
      if (!test && (!d.enabled || ev.fraction < d.minFraction)) return;
      this.engine.trigger({ amount: d.scale * ev.fraction, durationMs: d.durationMs, pattern: d.pattern, reason: 'damage' });
      this.log(`${test ? 'Test: ' : ''}Took ${(ev.fraction * 100).toFixed(0)}% HP damage`);
      return;
    }
    const e = cfg.events[ev.type];
    if (!e || (!e.enabled && !test)) return;
    const amount = ev.type === 'multikill' ? e.amount * Math.max(1, (ev.streak || 2) - 1) : e.amount;
    this.engine.trigger({ amount, durationMs: e.durationMs, pattern: e.pattern, reason: ev.type });
    // Spells and gold fire constantly, so keep them out of the event log.
    if (!['spellCast', 'gold'].includes(ev.type) || test) this.log(`${test ? 'Test: ' : ''}${TRIGGERS[ev.type]}${ev.streak ? ` x${ev.streak}` : ''}`);
  }

  test(type) {
    const wasPaused = this.engine.paused;
    this.engine.paused = false; // tests work even while stopped
    if (type === 'damage') this.onGameEvent({ type, fraction: 0.2 }, { test: true });
    else this.onGameEvent({ type, streak: type === 'multikill' ? 2 : undefined }, { test: true });
    if (wasPaused) {
      const last = this.engine.effects.at(-1);
      setTimeout(() => {
        if (!this.running) this.engine.paused = true;
      }, last ? last.durationMs : 0);
    }
  }

  startSimulation() {
    this.engine.active = true;
    const types = ['damage', 'damage', 'damage', 'spellCast', 'spellCast', 'gold', 'gold', 'kill', 'assist', 'death', 'teamTurret'];
    clearInterval(this.simTimer);
    this.simTimer = setInterval(() => {
      const type = types[Math.floor(Math.random() * types.length)];
      if (type === 'damage') this.onGameEvent({ type, fraction: 0.05 + Math.random() * 0.25 });
      else this.onGameEvent({ type });
    }, 3500);
  }

  async setSimulate(on) {
    const wasRunning = this.running;
    if (wasRunning) await this.stop();
    this.simulate = Boolean(on);
    this.engine.active = this.simulate || this.league.inGame;
    if (wasRunning) this.start();
    this.emit('change');
  }

  updateConfig(patch) {
    const before = this.config.intifaceUrl;
    this.store.update(patch);
    if (this.config.intifaceUrl !== before) this.toys.shutdown().then(() => this.toys.connect());
    this.emit('change');
    return this.config;
  }

  resetConfig() {
    this.store.reset();
    this.emit('change');
    return this.config;
  }

  state() {
    return {
      level: this.engine.level(),
      running: this.running,
      inGame: this.league.inGame,
      simulate: this.simulate,
      champion: this.league.championName,
      health: this.health,
      intiface: { connected: this.toys.connected, url: this.config.intifaceUrl, error: this.toys.lastError },
      devices: this.toys.describeDevices(),
      recent: this.recent.slice(0, 20),
      history: this.history,
    };
  }

  async shutdown() {
    clearInterval(this.loop);
    clearInterval(this.simTimer);
    this.league.stop();
    await Promise.race([this.toys.shutdown(), new Promise((r) => setTimeout(r, 2000))]);
  }
}

module.exports = { LeagueOfButtplug, TRIGGERS, DEFAULTS };
