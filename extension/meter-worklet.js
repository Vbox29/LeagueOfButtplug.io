// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Measures loudness on the audio thread. Timers in hidden pages get slowed to once a second,
// messages from here don't. Input 0 is the full sound, input 1 only its bass.

const REPORT_SECONDS = 0.04;

class Meter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sum = [0, 0];
    this.frames = 0;
  }

  process(inputs) {
    for (let i = 0; i < 2; i++) {
      const channels = inputs[i];
      for (const ch of channels) {
        let s = 0;
        for (let n = 0; n < ch.length; n++) s += ch[n] * ch[n];
        this.sum[i] += s / channels.length;
      }
    }
    this.frames += 128;
    if (this.frames >= sampleRate * REPORT_SECONDS) {
      const [rms, bass] = this.sum.map((s) => Math.sqrt(s / this.frames));
      this.port.postMessage({ rms, bass, dt: (this.frames / sampleRate) * 1000 });
      this.sum = [0, 0];
      this.frames = 0;
    }
    return true;
  }
}
registerProcessor('meter', Meter);
