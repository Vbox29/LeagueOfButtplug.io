#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// Headless version without the window: `npm run cli` (add --simulate for fake events).

const path = require('path');
const { ConfigStore } = require('./config');
const { LeagueOfButtplug } = require('./core');

const store = new ConfigStore(path.join(__dirname, '..'));
const app = new LeagueOfButtplug(store, { simulate: process.argv.includes('--simulate') });
app.init();
console.log('League Of Buttplug (console mode). Press Ctrl+C to quit; toys stop on exit.');

let quitting = false;
async function quit() {
  if (quitting) return;
  quitting = true;
  await app.shutdown();
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, quit);
