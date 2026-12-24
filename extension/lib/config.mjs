// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Default settings, shared by the popup, the service worker and the offscreen page.

export const DEFAULTS = {
  url: 'ws://127.0.0.1:12345', // Intiface Central. VibeConnect's built-in server uses port 12359.
  source: 'tab', // tab | computer
  mode: 'volume', // volume | bass | beat
  sensitivity: 1, // 0.25..3
  maxIntensity: 0.7, // hard cap on what is sent to the toy
  releaseMs: 250, // how slowly the toy settles after a loud moment
  gate: 0.005, // sounds quieter than this (RMS, 0..1) count as silence
  autoLevel: true, // adapt to quiet and loud sources
  useVibrate: true,
  useRotate: true,
  useOscillate: true,
  useSuction: true,
};

// Keep known keys with matching types only.
export function withDefaults(user) {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (user && typeof user[k] === typeof DEFAULTS[k]) out[k] = user[k];
  return out;
}
