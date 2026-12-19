#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// League Of Buttplug desktop entry point.
// Runs the app in the background and shows its window with Microsoft Edge's app mode
// (built into Windows 10/11), so the download stays small. Closing the window quits the app.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, exec } = require('child_process');
const { ConfigStore } = require('./config');
const { LeagueOfButtplug, TRIGGERS } = require('./core');
const { PATTERNS } = require('./intensity');
const { startServer } = require('./server');

const VERSION = require('../package.json').version; // inlined by the bundler
const PORT = 37135;
const DATA_DIR =
  process.platform === 'win32'
    ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'League Of Buttplug')
    : path.join(os.homedir(), '.config', 'league-of-buttplug');
fs.mkdirSync(DATA_DIR, { recursive: true });

// No console window in the packaged app, so keep a log file for troubleshooting.
const logStream = fs.createWriteStream(path.join(DATA_DIR, 'log.txt'), { flags: 'w' });
for (const level of ['log', 'warn', 'error']) {
  const orig = console[level].bind(console);
  console[level] = (...a) => {
    logStream.write(`${new Date().toISOString()} ${a.map(String).join(' ')}\n`);
    orig(...a);
  };
}
process.on('uncaughtException', (e) => console.error('Uncaught:', e?.stack || e));
process.on('unhandledRejection', (e) => console.error('Unhandled:', e?.stack || e));

const args = process.argv.slice(2);

(async function main() {
  // Already running? Just show its window again and exit.
  if (await isOurAppRunning(PORT)) {
    await openWindow(`http://127.0.0.1:${PORT}/`, { detach: true });
    process.exit(0);
  }

  const store = new ConfigStore(DATA_DIR);
  const core = new LeagueOfButtplug(store, { simulate: args.includes('--simulate') });

  const api = {
    init: () => ({ config: core.config, triggers: TRIGGERS, patterns: PATTERNS, version: VERSION, configPath: store.file, state: core.state() }),
    ping: () => ({ app: 'league-of-buttplug' }),
    updateConfig: (patch) => core.updateConfig(patch),
    resetConfig: () => core.resetConfig(),
    start: () => core.start(),
    stop: () => core.stop(),
    test: (type) => core.test(String(type)),
    rescan: () => core.toys.rescan(),
    simulate: (on) => core.setSimulate(on),
    open: (url) => {
      if (typeof url === 'string' && /^https:\/\/[^\s"]+$/.test(url)) openInBrowser(url);
    },
  };

  let srv;
  try {
    srv = await startServer({ api, state: () => core.state(), port: PORT });
  } catch {
    srv = await startServer({ api, state: () => core.state(), port: 0 });
  }
  console.log(`League Of Buttplug ${VERSION} running at ${srv.url}`);
  await core.init();

  let quitting = false;
  const quit = async () => {
    if (quitting) return;
    quitting = true;
    console.log('Quitting: stopping toys');
    await core.shutdown();
    srv.server.close();
    logStream.end(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, quit);

  if (args.includes('--no-window')) return; // headless, e.g. for testing

  const opened = await openWindow(srv.url);
  if (opened.child) {
    const startedAt = Date.now();
    opened.child.on('exit', () => {
      // Edge exits right away if it handed the window to another Edge process; fall back to watching the page.
      if (Date.now() - startedAt < 4000) watchStreams(srv, quit);
      else quit();
    });
  } else {
    watchStreams(srv, quit);
  }
})();

// Quit once the window has been closed for a while (used when we can't track the window process).
function watchStreams(srv, quit) {
  let seen = false;
  let emptySince = Date.now();
  setInterval(() => {
    if (srv.streams.size) {
      seen = true;
      emptySince = Date.now();
    } else if (Date.now() - emptySince > (seen ? 10000 : 60000)) {
      quit();
    }
  }, 1000);
}

function isOurAppRunning(port) {
  return fetch(`http://127.0.0.1:${port}/api/ping`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(800) })
    .then((r) => r.json())
    .then((j) => j?.app === 'league-of-buttplug')
    .catch(() => false);
}

function findBrowser() {
  const candidates =
    process.platform === 'win32'
      ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
          .filter(Boolean)
          .flatMap((base) => [
            path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
          ])
      : process.platform === 'darwin'
        ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
}

async function openWindow(url, { detach = false } = {}) {
  const browser = process.env.LOB_BROWSER || findBrowser();
  if (!browser) {
    openInBrowser(url);
    return {};
  }
  const child = spawn(
    browser,
    [
      `--app=${url}`,
      `--user-data-dir=${path.join(DATA_DIR, 'window')}`,
      '--window-size=500,760',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate',
      ...(process.env.LOB_BROWSER_ARGS ? process.env.LOB_BROWSER_ARGS.split(' ') : []),
    ],
    { detached: detach, stdio: 'ignore', windowsHide: false }
  );
  child.on('error', (e) => console.warn(`Could not open window with ${browser}: ${e.message}`));
  if (detach) child.unref();
  return { child };
}

function openInBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}
