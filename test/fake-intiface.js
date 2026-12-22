// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// A tiny fake Intiface Central (Buttplug spec v4 server) for tests.
const { WebSocketServer } = require('ws');

function startFakeIntiface(port = 0, { suction = false } = {}) {
  const outputs = []; // every OutputCmd received
  const stops = [];
  const device = {
    DeviceIndex: 0,
    DeviceName: 'Fake Kaipro',
    DeviceMessageTimingGap: 0,
    DeviceFeatures: {
      0: { FeatureIndex: 0, FeatureDescriptor: 'Motor', Output: { Vibrate: { Value: [0, 20] } }, Input: {} },
      ...(suction ? { 2: { FeatureIndex: 2, FeatureDescriptor: 'Suction', Output: { Constrict: { Value: [0, 5] } }, Input: {} } } : {}),
      1: { FeatureIndex: 1, FeatureDescriptor: 'Battery', Output: {}, Input: { Battery: { Value: [0, 100], Command: ['Read'] } } },
    },
  };
  const wss = new WebSocketServer({ port, host: '127.0.0.1' });
  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      for (const msg of JSON.parse(raw)) {
        const [type, body] = Object.entries(msg)[0];
        const reply = (m) => ws.send(JSON.stringify([m]));
        if (type === 'RequestServerInfo') reply({ ServerInfo: { Id: body.Id, ServerName: 'fake', MaxPingTime: 0, ProtocolVersionMajor: 4, ProtocolVersionMinor: 0 } });
        else if (type === 'RequestDeviceList') reply({ DeviceList: { Id: body.Id, Devices: { 0: device } } });
        else if (type === 'OutputCmd') { outputs.push(body); reply({ Ok: { Id: body.Id } }); }
        else if (type === 'StopCmd') { stops.push(body); reply({ Ok: { Id: body.Id } }); }
        else reply({ Ok: { Id: body.Id } });
      }
    });
  });
  return new Promise((resolve) => wss.on('listening', () => resolve({ url: `ws://127.0.0.1:${wss.address().port}`, outputs, stops, close: () => new Promise((r) => { for (const c of wss.clients) c.terminate(); wss.close(r); }) })));
}
module.exports = { startFakeIntiface };
