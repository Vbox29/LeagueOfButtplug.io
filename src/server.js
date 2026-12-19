// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// Local server for the app window. Listens on 127.0.0.1 only and rejects other websites.

const http = require('http');
const fs = require('fs');
const path = require('path');

const UI_DIR = path.join(__dirname, '..', 'ui');
// The Windows build bundles the UI files into the exe (see build/build-win.js).
let EMBED = null;
try {
  EMBED = require('./ui-embed.json');
} catch {
  EMBED = null;
}
const readAsset = (file) => (EMBED && EMBED[file] ? Buffer.from(EMBED[file], 'base64') : fs.readFileSync(path.join(UI_DIR, file)));
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css'],
  '/renderer.js': ['renderer.js', 'text/javascript'],
  '/lob.js': ['lob.js', 'text/javascript'],
  '/manifest.json': ['manifest.json', 'application/manifest+json'],
  '/assets/icon.png': ['../assets/icon.png', 'image/png'],
  '/favicon.ico': ['../assets/icon.ico', 'image/x-icon'],
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 1e5) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

// api: { name: async (arg) => result }, state: () => object
function startServer({ api, state, port = 0 }) {
  const streams = new Set();
  const server = http.createServer(async (req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    if (!['127.0.0.1', 'localhost'].includes(host)) return res.writeHead(403).end();
    const origin = req.headers.origin;
    if (req.method === 'POST' && origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return res.writeHead(403).end();
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        return res.end(readAsset(file));
      }
      if (req.method === 'GET' && url.pathname === '/api/stream') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        streams.add(res);
        req.on('close', () => streams.delete(res));
        return;
      }
      const m = url.pathname.match(/^\/api\/(\w+)$/);
      if (req.method === 'POST' && m && Object.hasOwn(api, m[1])) {
        const { arg } = await readBody(req);
        const result = await api[m[1]](arg);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(result ?? null));
      }
      res.writeHead(404).end();
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain' }).end(String(e?.message || e));
    }
  });

  const timer = setInterval(() => {
    if (!streams.size) return;
    const msg = `data: ${JSON.stringify(state())}\n\n`;
    for (const s of streams) s.write(msg);
  }, 100);
  server.on('close', () => clearInterval(timer));

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/`, streams }));
  });
}

module.exports = { startServer };
