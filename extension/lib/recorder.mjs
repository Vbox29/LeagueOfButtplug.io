// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Collects loudness while something plays, placed on the video's own timeline when there is one.

import { SAMPLE_MS } from './funscript.mjs';

const CLOCK_TIMEOUT_MS = 3000;

export class Recorder {
  constructor(name, now = () => Date.now()) {
    this.name = name;
    this.now = now;
    this.samples = []; // index = time / SAMPLE_MS, value = [rms, bass]
    this.elapsed = 0;
    this.clock = null;
  }

  get hasVideo() { return !!this.clock; }
  get durationMs() { return this.samples.length * SAMPLE_MS; }

  setClock(c) {
    // Pages can hold several players (ads, previews). Stay with the biggest one that plays.
    const current = this.clock && this.now() - this.clock.at < CLOCK_TIMEOUT_MS ? this.clock : null;
    if (current?.playing && c.size < current.size) return;
    if (!this.clock) this.samples = []; // what came before wasn't on the video's timeline
    this.clock = c;
  }

  add(rms, bass, dt) {
    let end; // time at the end of this measurement
    let span = dt;
    if (this.clock) {
      if (!this.clock.playing) return;
      end = this.clock.t + (this.now() - this.clock.at) * this.clock.rate;
      span = dt * this.clock.rate;
    } else {
      end = this.elapsed += dt;
    }
    const first = Math.max(0, Math.round((end - span) / SAMPLE_MS));
    const last = Math.max(first + 1, Math.round(end / SAMPLE_MS));
    for (let i = first; i < last; i++) this.samples[i] = [rms, bass]; // replaying a part overwrites it
  }

  export() {
    const round = (v) => Math.round(v * 1e5) / 1e5;
    return { name: this.name, samples: Array.from(this.samples, (s) => (s ? s.map(round) : [0, 0])) };
  }
}
