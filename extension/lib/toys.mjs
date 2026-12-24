// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Talks to Intiface Central (or another Buttplug v4 server). Browser version of ../../src/toys.js.

import { ButtplugClient, ButtplugBrowserWebsocketClientConnector, DeviceOutput, OutputType } from '../vendor/buttplug.mjs';

const OUTPUTS = [
  { type: OutputType.Vibrate, make: (p) => DeviceOutput.Vibrate.percent(p), key: 'useVibrate' },
  { type: OutputType.Rotate, make: (p) => DeviceOutput.Rotate.percent(p), key: 'useRotate' },
  { type: OutputType.Oscillate, make: (p) => DeviceOutput.Oscillate.percent(p), key: 'useOscillate' },
  { type: OutputType.Constrict, make: (p) => DeviceOutput.Constrict.percent(p), key: 'useSuction', gapMs: 500 },
  { type: OutputType.Inflate, make: (p) => DeviceOutput.Inflate.percent(p), key: 'useSuction', gapMs: 500 },
];
const GAP_MS = 90; // Bluetooth toys can't follow much more than 10 updates a second
const RETRY_MS = 5000;
const SCAN_MS = 30000;

export class Toys {
  constructor(getConfig, onChange = () => {}) {
    this.getConfig = getConfig;
    this.onChange = onChange;
    this.client = null;
    this.status = 'off'; // off | connecting | on | retrying
    this.last = new Map(); // 'device:output' -> { level, at }
    this.pending = null;
    this.sending = false;
    this.retryTimer = null;
    this.scanTimer = null;
    this.attempt = 0; // bumped to cancel an older connect that is still waiting
  }

  list() {
    if (this.status !== 'on') return [];
    return [...this.client.devices.values()].map((d) => ({
      name: d.displayName || d.name,
      usable: OUTPUTS.some((o) => d.hasOutput(o.type)),
    }));
  }

  setStatus(s) {
    this.status = s;
    this.onChange();
  }

  async connect() {
    if (this.status === 'on' || this.status === 'connecting') return;
    clearTimeout(this.retryTimer);
    const attempt = ++this.attempt;
    this.setStatus('connecting');
    const client = new ButtplugClient('Buttplug Audio Sync');
    client.on('deviceadded', () => this.onChange());
    client.on('deviceremoved', () => { this.last.clear(); this.onChange(); });
    client.on('disconnect', () => { if (this.client === client) this.retry(); });
    try {
      await client.connect(new ButtplugBrowserWebsocketClientConnector(this.getConfig().url));
    } catch {
      if (attempt === this.attempt) this.retry();
      return;
    }
    if (attempt !== this.attempt) { // cancelled while waiting
      client.disconnect().catch(() => {});
      return;
    }
    this.client = client;
    this.last.clear();
    this.setStatus('on');
    this.scan();
  }

  retry() {
    this.client = null;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), RETRY_MS);
    this.setStatus('retrying');
  }

  scan() {
    const client = this.client;
    if (!client?.connected) return;
    client.startScanning().catch(() => {});
    clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(() => client.connected && client.stopScanning().catch(() => {}), SCAN_MS);
  }

  async disconnect() {
    this.attempt++;
    clearTimeout(this.retryTimer);
    clearTimeout(this.scanTimer);
    const client = this.client;
    await this.stop();
    this.client = null;
    this.setStatus('off');
    if (client?.connected) await client.disconnect().catch(() => {});
  }

  // Send a level (0..1) to every toy. Only the newest level waits, so there is never a backlog.
  async setLevel(level) {
    this.pending = level;
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.pending !== null) {
        const next = this.pending;
        this.pending = null;
        await this.send(next);
      }
    } finally {
      this.sending = false;
    }
  }

  async send(level) {
    if (!this.client?.connected) return;
    const cfg = this.getConfig();
    const now = Date.now();
    const jobs = [];
    for (const d of this.client.devices.values()) {
      for (const o of OUTPUTS) {
        if (!cfg[o.key] || !d.hasOutput(o.type)) continue;
        const key = `${d.index}:${o.type}`;
        const last = this.last.get(key);
        if (last && last.level === level) continue;
        // Skip tiny or too frequent changes, but always let an exact zero through.
        if (last && level !== 0 && (Math.abs(last.level - level) < 0.01 || now - last.at < (o.gapMs ?? GAP_MS))) continue;
        this.last.set(key, { level, at: now });
        jobs.push(d.runOutput(o.make(level)).catch((e) => console.warn(`${d.name}: ${o.type} failed`, e)));
      }
    }
    await Promise.all(jobs);
  }

  async stop() {
    this.pending = null;
    this.last.clear();
    if (this.client?.connected) await this.client.stopAllDevices().catch(() => {});
  }
}
