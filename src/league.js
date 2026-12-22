// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// Reads the League of Legends Live Client Data API (served by the game itself on 127.0.0.1:2999
// while you are in a match) and turns it into simple game events.
// Docs: https://developer.riotgames.com/docs/lol#game-client-api_live-client-data-api

const https = require('https');
const { EventEmitter } = require('events');

// The game uses a self-signed certificate on localhost, so skip verification for this agent only.
const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

function getJson(url, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent, timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode }));
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

// Names in events may be "Name#TAG", just "Name", or an old summoner name. Collect them all.
function namesOf(p) {
  const out = new Set();
  for (const v of [p?.riotId, p?.riotIdGameName, p?.summonerName]) {
    if (typeof v === 'string' && v) {
      out.add(v.toLowerCase());
      out.add(v.split('#')[0].toLowerCase());
    }
  }
  return out;
}

class LeagueWatcher extends EventEmitter {
  constructor(getConfig) {
    super();
    this.getConfig = getConfig;
    this.timer = null;
    this.inGame = false;
    this.resetGameState();
  }

  resetGameState() {
    this.lastEventId = -1;
    this.lastHealth = null;
    this.lastMaxHealth = null;
    this.lastResource = null;
    this.lastResourceMax = null;
    this.lastGold = null;
    this.me = null; // { names:Set, team }
    this.players = []; // [{ names:Set, team }]
    this.championName = '';
    this.gameTime = 0;
  }

  start() {
    if (this.timer) return;
    const loop = async () => {
      await this.poll();
      this.timer = setTimeout(loop, this.getConfig().pollMs);
    };
    this.timer = setTimeout(loop, 0);
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  async poll() {
    let data;
    try {
      data = await getJson(`${this.getConfig().leagueUrl}/liveclientdata/allgamedata`);
    } catch (e) {
      // Connection refused = no game running. 404 = loading screen. Either way: not in game.
      if (this.inGame) {
        this.inGame = false;
        this.resetGameState();
        this.emit('status', { inGame: false });
      }
      return;
    }
    this.handleData(data);
  }

  // Separated from poll() so it can be unit tested with recorded data.
  handleData(data) {
    const ap = data?.activePlayer;
    const stats = ap?.championStats;
    if (!ap || !stats) return; // spectator mode or still loading

    const firstPoll = !this.inGame;
    if (firstPoll) {
      this.inGame = true;
      this.resetGameState();
    }

    // Identify me and everyone's team.
    const myNames = namesOf(ap);
    this.players = (data.allPlayers || []).map((p) => ({ names: namesOf(p), team: p.team, champ: p.championName }));
    const meEntry = this.players.find((p) => [...p.names].some((n) => myNames.has(n)));
    this.me = { names: myNames, team: meEntry?.team || null };
    this.championName = meEntry?.champ || '';
    this.gameTime = data.gameData?.gameTime || 0;

    if (firstPoll) {
      this.emit('status', { inGame: true, champion: this.championName, team: this.me.team });
    }

    // --- Damage taken, from health going down ---
    const hp = Number(stats.currentHealth);
    const maxHp = Number(stats.maxHealth);
    if (Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0) {
      if (this.lastHealth !== null && hp < this.lastHealth && maxHp >= this.lastMaxHealth) {
        const fraction = (this.lastHealth - hp) / maxHp;
        this.emit('game', { type: 'damage', fraction, hp, maxHp });
      }
      this.lastHealth = hp;
      this.lastMaxHealth = maxHp;
      this.emit('health', { hp, maxHp, fraction: hp / maxHp });
    }

    // --- Casting a spell, from mana or energy going down ---
    // (Rage, fury, heat and similar bars rise and decay on their own, so they're ignored.)
    const res = Number(stats.resourceValue);
    const resMax = Number(stats.resourceMax);
    const resType = String(stats.resourceType || '').toUpperCase();
    if (['MANA', 'ENERGY'].includes(resType) && Number.isFinite(res) && Number.isFinite(resMax) && resMax > 0) {
      const spent = this.lastResource === null ? 0 : this.lastResource - res;
      if (spent > 0 && resMax >= this.lastResourceMax && spent / resMax >= 0.015) {
        this.emit('game', { type: 'spellCast', fraction: spent / resMax });
      }
      this.lastResource = res;
      this.lastResourceMax = resMax;
    }

    // --- Earning gold (last hits, plates, kills); passive income is only a few gold per poll ---
    const gold = Number(ap.currentGold);
    if (Number.isFinite(gold)) {
      if (this.lastGold !== null && gold - this.lastGold >= 10) {
        this.emit('game', { type: 'gold', amount: gold - this.lastGold });
      }
      this.lastGold = gold;
    }

    // --- Discrete events ---
    const events = data.events?.Events || [];
    if (firstPoll) {
      // Started mid-game: don't replay old events.
      for (const ev of events) this.lastEventId = Math.max(this.lastEventId, ev.EventID);
      return;
    }
    for (const ev of events) {
      if (ev.EventID <= this.lastEventId) continue;
      this.lastEventId = ev.EventID;
      this.handleEvent(ev);
    }
  }

  isMe(name) {
    if (typeof name !== 'string' || !this.me) return false;
    const n = name.toLowerCase();
    return this.me.names.has(n) || this.me.names.has(n.split('#')[0]);
  }

  teamOf(name) {
    if (typeof name !== 'string') return null;
    const n = name.toLowerCase();
    const p = this.players.find((pl) => pl.names.has(n) || pl.names.has(n.split('#')[0]));
    if (p) return p.team;
    // Minions and turrets: "Minion_T100..." / "Turret_T1_..." -> T100/T1 is ORDER (blue), T200/T2 is CHAOS (red)
    if (/_T(100|1)(?!\d)/.test(name)) return 'ORDER';
    if (/_T(200|2)(?!\d)/.test(name)) return 'CHAOS';
    return null;
  }

  myTeam(name) {
    return this.me?.team && this.teamOf(name) === this.me.team;
  }

  handleEvent(ev) {
    const emit = (type, extra = {}) => this.emit('game', { type, raw: ev, ...extra });
    switch (ev.EventName) {
      case 'ChampionKill':
        if (this.isMe(ev.VictimName)) emit('death');
        else if (this.isMe(ev.KillerName)) emit('kill');
        else if ((ev.Assisters || []).some((a) => this.isMe(a))) emit('assist');
        break;
      case 'Multikill':
        if (this.isMe(ev.KillerName)) emit('multikill', { streak: ev.KillStreak || 2 });
        break;
      case 'FirstBlood':
        if (this.isMe(ev.Recipient)) emit('firstBlood');
        break;
      case 'Ace':
        if (this.me?.team && ev.AcingTeam === this.me.team) emit('ace');
        break;
      case 'DragonKill':
      case 'HeraldKill':
      case 'HordeKill':
      case 'AtakhanKill':
        if (this.myTeam(ev.KillerName)) emit('teamDragon', { what: ev.EventName });
        break;
      case 'BaronKill':
        if (this.myTeam(ev.KillerName)) emit('teamBaron');
        break;
      case 'TurretKilled':
      case 'InhibKilled': {
        // The destroyed structure's owner is in its name; it's good for us if it's the enemy's.
        const victimTeam = this.teamOf(ev.TurretKilled || ev.InhibKilled || '');
        if (this.me?.team && victimTeam && victimTeam !== this.me.team) emit('teamTurret');
        break;
      }
      case 'GameEnd':
        emit(ev.Result === 'Win' ? 'victory' : 'defeat');
        break;
      default:
        break;
    }
  }
}

module.exports = { LeagueWatcher, getJson, namesOf };
