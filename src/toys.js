// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// Talks to Intiface Central over the Buttplug protocol (buttplug npm v5, spec v4).

const { EventEmitter } = require('events');
const {
  ButtplugClient,
  ButtplugNodeWebsocketClientConnector,
  DeviceOutput,
  OutputType,
} = require('buttplug');

const OUTPUTS = [
  { type: OutputType.Vibrate, make: (p) => DeviceOutput.Vibrate.percent(p), cfgKey: 'useVibrate' },
  { type: OutputType.Rotate, make: (p) => DeviceOutput.Rotate.percent(p), cfgKey: 'useRotate' },
  { type: OutputType.Oscillate, make: (p) => DeviceOutput.Oscillate.percent(p), cfgKey: 'useOscillate' },
  // Suction: Buttplug exposes air pumps and suction as Constrict or Inflate. Pumps are slow,
  // so these are updated at most twice a second.
  { type: OutputType.Constrict, make: (p) => DeviceOutput.Constrict.percent(p), cfgKey: 'useSuction', slow: true },
  { type: OutputType.Inflate, make: (p) => DeviceOutput.Inflate.percent(p), cfgKey: 'useSuction', slow: true },
];
const SLOW_MS = 500;

class ToyManager extends EventEmitter {
  constructor(getConfig) {
    super();
    this.getConfig = getConfig;
    this.client = null;
    this.connected = false;
    this.lastSent = new Map(); // device index -> last level
    this.lastSlow = new Map(); // 'index:type' -> { level, at } for suction
    this.sending = false;
    this.pending = null;
    this.retryTimer = null;
    this.stopped = false;
    this.lastError = '';
  }

  devices() {
    return this.client ? [...this.client.devices.values()] : [];
  }

  // Devices that can do at least one of the motions we drive.
  usableDevices() {
    return this.devices().filter((d) => OUTPUTS.some((o) => d.hasOutput(o.type)));
  }

  describeDevices() {
    return this.devices().map((d) => ({
      index: d.index,
      name: d.displayName || d.name,
      outputs: [...new Set(OUTPUTS.filter((o) => d.hasOutput(o.type)).map((o) => (o.slow ? 'Suction' : o.type)))],
      level: this.lastSent.get(d.index) ?? 0,
    }));
  }

  async connect() {
    this.stopped = false;
    clearTimeout(this.retryTimer);
    const url = this.getConfig().intifaceUrl;
    const client = new ButtplugClient('League Of Buttplug');
    client.on('deviceadded', (d) => {
      console.log(`[toys] Toy connected: ${d.displayName || d.name} (outputs: ${OUTPUTS.filter((o) => d.hasOutput(o.type)).map((o) => o.type).join(', ') || 'none we can drive'})`);
      this.emit('change');
    });
    client.on('deviceremoved', (d) => {
      console.log(`[toys] Toy disconnected: ${d.displayName || d.name}`);
      this.lastSent.delete(d.index);
      this.emit('change');
    });
    client.on('disconnect', () => {
      if (this.client !== client) return;
      console.log('[toys] Lost connection to Intiface Central.');
      this.connected = false;
      this.emit('change');
      this.scheduleRetry();
    });
    try {
      await client.connect(new ButtplugNodeWebsocketClientConnector(url));
      this.client = client;
      this.connected = true;
      this.lastError = '';
      console.log(`[toys] Connected to Intiface Central at ${url}`);
      await client.startScanning();
      // Intiface keeps scanning; stop after a while to save battery on BLE adapters.
      setTimeout(() => client.connected && client.stopScanning().catch(() => {}), 30000);
      this.emit('change');
      return true;
    } catch (e) {
      this.lastError = String(e?.message || e);
      console.log(`[toys] Could not reach Intiface Central at ${url} (${this.lastError}). Is it running with "Start Server" pressed? Retrying in 5s.`);
      this.emit('change');
      this.scheduleRetry();
      return false;
    }
  }

  scheduleRetry() {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), 5000);
  }

  async rescan() {
    if (!this.client?.connected) return;
    await this.client.startScanning();
    setTimeout(() => this.client?.connected && this.client.stopScanning().catch(() => {}), 30000);
  }

  // Send a level (0..1) to every usable toy. Coalesces calls so we never queue up a backlog.
  setLevel(level) {
    this.pending = level;
    if (!this.sending) this.flush();
  }

  async flush() {
    this.sending = true;
    try {
      while (this.pending !== null) {
        const level = this.pending;
        this.pending = null;
        await this.sendNow(level);
      }
    } finally {
      this.sending = false;
    }
  }

  async sendNow(level) {
    if (!this.client?.connected) return;
    const cfg = this.getConfig();
    const jobs = [];
    const send = (d, o) =>
      jobs.push(d.runOutput(o.make(level)).catch((e) => console.warn(`[toys] ${d.name}: ${o.type} failed: ${e?.message || e}`)));
    const now = Date.now();
    for (const d of this.usableDevices()) {
      const outputs = OUTPUTS.filter((o) => cfg[o.cfgKey] && d.hasOutput(o.type));
      // Fast motions: skip tiny changes, but always send an exact zero so toys actually stop.
      const prev = this.lastSent.get(d.index);
      if (!(prev !== undefined && Math.abs(prev - level) < 0.01 && !(level === 0 && prev !== 0))) {
        this.lastSent.set(d.index, level);
        for (const o of outputs) if (!o.slow) send(d, o);
      }
      // Slow motions (suction): rate-limited, and they catch up once the limit passes.
      for (const o of outputs) {
        if (!o.slow) continue;
        const key = `${d.index}:${o.type}`;
        const last = this.lastSlow.get(key);
        if (last && Math.abs(last.level - level) < 0.01) continue;
        if (last && now - last.at < SLOW_MS && level !== 0) continue;
        this.lastSlow.set(key, { level, at: now });
        send(d, o);
      }
    }
    await Promise.all(jobs);
  }

  async stopAll() {
    this.pending = null;
    this.lastSent.clear();
    this.lastSlow.clear();
    if (this.client?.connected) await this.client.stopAllDevices().catch(() => {});
  }

  async shutdown() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    await this.stopAll();
    if (this.client?.connected) await this.client.disconnect().catch(() => {});
  }
}

module.exports = { ToyManager };
