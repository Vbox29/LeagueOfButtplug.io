// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// Bridge between the window and the app: same window.lob API the UI uses, over local HTTP.
(function () {
  const call = (name, arg) =>
    fetch('/api/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ arg }),
    }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))));

  window.lob = {
    init: () => call('init'),
    updateConfig: (patch) => call('updateConfig', patch),
    resetConfig: () => call('resetConfig'),
    start: () => call('start'),
    stop: () => call('stop'),
    test: (type) => call('test', type),
    rescan: () => call('rescan'),
    simulate: (on) => call('simulate', on),
    open: (url) => call('open', url),
    onState: (cb) => {
      const es = new EventSource('/api/stream');
      es.onmessage = (m) => cb(JSON.parse(m.data));
    },
  };
})();
