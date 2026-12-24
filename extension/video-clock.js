// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
// Runs in the tab while a funscript is recorded. Reports the main video's playback position.

(() => {
  if (window.__audioSyncClock) return; // already running in this page
  window.__audioSyncClock = true;
  const area = (v) => v.clientWidth * v.clientHeight;
  const report = () => {
    const videos = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0);
    const video = videos.sort((a, b) => !b.paused - !a.paused || area(b) - area(a))[0];
    if (!video) return;
    chrome.runtime.sendMessage({
      to: 'offscreen',
      type: 'clock',
      t: video.currentTime * 1000,
      at: Date.now(),
      rate: video.playbackRate,
      playing: !video.paused && !video.seeking && video.readyState > 2,
      size: area(video),
    }).catch(() => {});
  };
  // Media events don't bubble, but they can be caught on the way down.
  for (const e of ['timeupdate', 'play', 'playing', 'pause', 'seeking', 'seeked', 'waiting', 'ratechange']) {
    document.addEventListener(e, report, true);
  }
  setInterval(report, 1000);
  report();
})();
