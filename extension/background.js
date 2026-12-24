// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Opens the offscreen page, gets permission to hear the tab, and handles the stop shortcut.

import { withDefaults } from './lib/config.mjs';

const loadConfig = async () => withDefaults((await chrome.storage.local.get('config')).config);
const send = (msg) => chrome.runtime.sendMessage({ to: 'offscreen', ...msg });

const hasOffscreen = async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;

let ready = null; // resolves once the offscreen page is listening
let markReady = null;
async function ensureOffscreen() {
  if (ready) return ready;
  if (await hasOffscreen()) return; // still there from before this worker restarted
  ready ??= new Promise((resolve, reject) => {
    markReady = resolve;
    chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA', 'DISPLAY_MEDIA'],
      justification: 'Listens to the sound you picked so the toy can follow it.',
    }).catch(reject);
  }).finally(() => { ready = null; });
  return ready;
}

async function start({ source, tabId, label, record }) {
  await ensureOffscreen();
  let streamId;
  if (source === 'tab') {
    await send({ type: 'stop' }).catch(() => {}); // a tab can only be captured once at a time
    streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  }
  await send({ type: 'start', source, streamId, label, record }).catch(() => {});
}

// Reads the playback position of the tab's video, so a recording lines up with it.
async function followVideo({ tabId }) {
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['video-clock.js'] });
}

const actions = {
  getConfig: loadConfig,
  open: ensureOffscreen,
  start,
  followVideo,
  ready: async () => markReady?.(),
  badge: async ({ on }) => {
    await chrome.action.setBadgeBackgroundColor({ color: '#0ac8b9' });
    await chrome.action.setBadgeText({ text: on ? 'ON' : '' });
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const action = msg.to === 'background' && actions[msg.type];
  if (!action) return false;
  action(msg).then(reply, (e) => reply({ error: e.message }));
  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'stop' && (await hasOffscreen())) send({ type: 'stop' }).catch(() => {});
});
