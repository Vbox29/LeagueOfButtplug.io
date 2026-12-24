# Buttplug Audio Sync

A Chrome extension that makes your toy follow the sound of a tab or your whole computer, and turns
sound into funscripts. It works with any toy [Intiface Central](https://intiface.com/central/) can drive.
Needs Chrome 116 or newer (Edge should work too).

## Install

1. Unzip `ButtplugAudioSync-chrome.zip` somewhere permanent (or use this `extension` folder).
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Press **Load unpacked** and pick the folder with `manifest.json` in it.
4. Pin the extension with the puzzle icon.

## React to sound

1. Start the server in Intiface Central and connect your toy there. If the toy is connected in VibeConnect
   instead, press **VibeConnect** under **More settings** (port 12359, not tested yet).
2. Open a tab with sound, open the extension and press **Start**.
   For games and other apps, pick **Whole computer**, then **Entire screen** with system audio turned on.
   Chrome offers system audio on Windows; the picture is never used.
3. Choose what the toy reacts to: overall **Volume**, only the **Bass**, or a pulse on each of the **Beats**.

It keeps running when the popup closes. **Alt+Shift+S** stops everything, and so does closing the tab.
Intiface normally accepts one app at a time, so close League Of Buttplug first.

## Make funscripts

- **From files:** press **Make from video files** and choose one or more videos (up to 2 GB each).
- **From a website:** open the video, press **Record this sound**, play it, then press **Stop and make script**.
  It records at playing speed. You can pause or skip. If a site embeds its player from another site, the
  extension can't see it, so timing starts when you press record: start the video right then.

Pick **For vibrating toys** (position means strength) or **For strokers** (each beat moves to the other end).
The scripts come from sound only. They don't look at the picture.

## Privacy

Sound is measured on your computer and never saved or uploaded. The extension only talks to the toy server.

## License

AGPL-3.0-or-later, like the rest of this repository. `vendor/buttplug.mjs` is the unmodified web build of
[buttplug](https://www.npmjs.com/package/buttplug) 5.0.2 (BSD-3-Clause), which includes eventemitter3 (MIT).
