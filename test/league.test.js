// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { LeagueWatcher } = require('../src/league');
const { DEFAULTS } = require('../src/config');

// Shaped like a real /liveclientdata/allgamedata response (trimmed).
function snapshot({ hp = 1000, maxHp = 1000, events = [] } = {}) {
  return {
    activePlayer: { riotId: 'Ethan#NA1', riotIdGameName: 'Ethan', summonerName: 'Ethan#NA1', championStats: { currentHealth: hp, maxHealth: maxHp } },
    allPlayers: [
      { riotId: 'Ethan#NA1', riotIdGameName: 'Ethan', summonerName: 'Ethan#NA1', championName: 'Ahri', team: 'ORDER' },
      { riotId: 'Buddy#NA1', riotIdGameName: 'Buddy', summonerName: 'Buddy#NA1', championName: 'Leona', team: 'ORDER' },
      { riotId: 'Foe#EUW', riotIdGameName: 'Foe', summonerName: 'Foe#EUW', championName: 'Zed', team: 'CHAOS' },
    ],
    events: { Events: events },
    gameData: { gameTime: 300 },
  };
}

function watch() {
  const w = new LeagueWatcher(() => DEFAULTS);
  const got = [];
  w.on('game', (e) => got.push(e));
  return { w, got };
}

test('detects health loss as damage, ignores healing and max HP drops', () => {
  const { w, got } = watch();
  w.handleData(snapshot({ hp: 1000 }));
  w.handleData(snapshot({ hp: 800 }));
  assert.equal(got.length, 1);
  assert.equal(got[0].type, 'damage');
  assert.ok(Math.abs(got[0].fraction - 0.2) < 1e-9);
  w.handleData(snapshot({ hp: 900 })); // heal
  w.handleData(snapshot({ hp: 850, maxHp: 950 })); // sold an HP item
  assert.equal(got.length, 1);
});

test('does not replay events from before the app saw the game', () => {
  const { w, got } = watch();
  w.handleData(snapshot({ events: [{ EventID: 0, EventName: 'GameStart' }, { EventID: 1, EventName: 'ChampionKill', KillerName: 'Ethan', VictimName: 'Foe', Assisters: [] }] }));
  assert.equal(got.length, 0);
});

test('maps kills, deaths, assists and team objectives to the right player', () => {
  const { w, got } = watch();
  w.handleData(snapshot({ events: [{ EventID: 0, EventName: 'GameStart' }] }));
  w.handleData(snapshot({ events: [
    { EventID: 1, EventName: 'ChampionKill', KillerName: 'Ethan', VictimName: 'Foe', Assisters: [] },
    { EventID: 2, EventName: 'ChampionKill', KillerName: 'Foe', VictimName: 'Ethan#NA1', Assisters: [] },
    { EventID: 3, EventName: 'ChampionKill', KillerName: 'Buddy', VictimName: 'Foe', Assisters: ['Ethan'] },
    { EventID: 4, EventName: 'ChampionKill', KillerName: 'Foe', VictimName: 'Buddy', Assisters: [] },
    { EventID: 5, EventName: 'Multikill', KillerName: 'Ethan', KillStreak: 3 },
    { EventID: 6, EventName: 'DragonKill', KillerName: 'Buddy', DragonType: 'Fire', Stolen: 'False', Assisters: [] },
    { EventID: 7, EventName: 'DragonKill', KillerName: 'Foe', DragonType: 'Fire', Stolen: 'False', Assisters: [] },
    { EventID: 8, EventName: 'TurretKilled', KillerName: 'Minion_T100L1S04N0005', TurretKilled: 'Turret_T2_R_03_A', Assisters: [] },
    { EventID: 9, EventName: 'TurretKilled', KillerName: 'Foe', TurretKilled: 'Turret_T1_L_03_A', Assisters: [] },
    { EventID: 10, EventName: 'BaronKill', KillerName: 'Ethan', Stolen: 'False', Assisters: [] },
    { EventID: 11, EventName: 'Ace', Acer: 'Ethan', AcingTeam: 'ORDER' },
    { EventID: 12, EventName: 'FirstBlood', Recipient: 'Ethan' },
    { EventID: 13, EventName: 'GameEnd', Result: 'Win' },
  ] }));
  assert.deepEqual(got.map((e) => e.type), ['kill', 'death', 'assist', 'multikill', 'teamDragon', 'teamTurret', 'teamBaron', 'ace', 'firstBlood', 'victory']);
  assert.equal(got[3].streak, 3);
  // Same events again are not repeated
  w.handleData(snapshot({ events: [{ EventID: 13, EventName: 'GameEnd', Result: 'Win' }] }));
  assert.equal(got.length, 10);
});

test('detects spell casts from mana drops and gold from last hits', () => {
  const { w, got } = watch();
  const snap = (mana, gold, resMax = 500, type = 'MANA') => {
    const s = snapshot();
    Object.assign(s.activePlayer.championStats, { resourceValue: mana, resourceMax: resMax, resourceType: type });
    s.activePlayer.currentGold = gold;
    return s;
  };
  w.handleData(snap(500, 500));
  w.handleData(snap(440, 501)); // cast a 60 mana spell, passive gold
  w.handleData(snap(441, 522)); // regen, last hit for 21
  w.handleData(snap(400, 100, 400)); // bought an item that lowered max mana: no cast, no gold
  w.handleData(snap(398, 101, 400)); // tiny drop under 1.5%: ignored
  assert.deepEqual(got.map((e) => e.type), ['spellCast', 'gold']);
  assert.equal(got[1].amount, 21);

  const fury = watch();
  fury.w.handleData(snap(100, 0, 100, 'FURY'));
  fury.w.handleData(snap(20, 0, 100, 'FURY'));
  assert.equal(fury.got.length, 0, 'fury decay is not a cast');
});
