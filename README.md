# League Of Buttplug

A small desktop app that makes your toy react to what happens to you in League of Legends.
It works with any toy that [Intiface Central](https://intiface.com/central/) supports (vibrate,
rotate or oscillate), not just Lovense. The layout is inspired by
[OverStim](https://codeberg.org/pharmercy/OverStim).

## How it works

- **League** serves a local data feed on `https://127.0.0.1:2999` during every match. It is Riot's official
  [Live Client Data API](https://developer.riotgames.com/docs/lol#game-client-api_live-client-data-api).
  The app reads it 4 times a second. It doesn't read your screen or the game's memory, and it doesn't inject anything.
- **Triggers** fire on game events. Each one has a strength, a duration and a pattern:
  - `fade` starts strong and dies down.
  - `hold` stays steady.
  - `pulse` switches on and off.
  - `wave` swells up and down.
  - `ramp` builds up.
  - `silence` turns the toy off for the duration.
- Triggers stack on top of a **base intensity** and never go above the **max intensity**.
- **Taking damage** fires a trigger sized to how much HP you lost.
- **Casting a spell** fires when your mana or energy drops. **Earning gold** fires on last hits, plates and kills.
  Riot's feed doesn't report damage you deal or spell shields, so these are the closest reliable signals.
- **Low health heartbeat** plays a double-beat on top of everything while your HP is under a threshold.
- **Intiface Central** drives your toy over Bluetooth.

## Quick start (Windows)

1. Install and open [Intiface Central](https://intiface.com/central/) and press **Start Server**.
   Then go to **Devices**, press **Start Scanning**, and turn on your toy. It must appear in Intiface's list.
2. Unzip `LeagueOfButtplug-windows.zip` anywhere and run `League Of Buttplug.exe`.
   Its window opens through Microsoft Edge's app mode, which is built into Windows 10 and 11,
   so the download stays around 15 MB. Your toy shows up in the **Device** list.
   Closing the window quits the app.
3. Click a trigger to edit it. The curve under the editor shows the pattern you picked. Press ▶ to feel it.
4. Start a League game. The status bar switches to **League: in game** once you are past the loading screen.

The menu bar works like this:
- **Start** and **Stop** turn reactions on and off. Stop also stops the toy immediately.
- **Extras** has **Simulation mode**, which sends random fake game events so you can try it without League.
  `Simulate.bat` opens the app in that mode.
- **Settings** has base and max intensity, which motions to use (vibrate, rotate, oscillate, suction),
  and the Intiface address. Suction drives toys that Intiface lists with a Constrict or Inflate control,
  updated at most twice a second because pumps are slow.

Settings are saved in `%APPDATA%\League Of Buttplug\config.json`, next to a `log.txt` for troubleshooting.
Closing the app always stops your toys first.

## Run from source

Needs [Node.js 22 or newer](https://nodejs.org/).

```
npm install
npm start            # open the app (window via Edge/Chrome app mode)
npm run simulate     # same, with fake game events
npm run cli          # no window, console only
npm test             # unit tests (uses a fake Intiface server)
npm run build:win    # builds dist/League Of Buttplug/League Of Buttplug.exe (any OS; install UPX for the small size)
```

## Troubleshooting

- **Intiface: not connected.** Open Intiface Central and press Start Server. The app retries every 5 seconds.
- **No toys.** Your toy has to appear in Intiface Central first. If Intiface doesn't list it, Buttplug
  doesn't support that model yet. Check [iostindex.com](https://iostindex.com) or ask on the
  [Buttplug Discord](https://discord.buttplug.io).
- **League: waiting for game** during a match. The feed only exists once the match has loaded.
  Spectating and replays don't count.
- **Windows SmartScreen warning.** The app isn't code-signed. Click "More info", then "Run anyway".

## Chrome extension

[`extension/`](extension/) holds **Buttplug Audio Sync**, a separate Chrome extension that makes a toy follow the
sound of a tab or your computer, and makes funscripts from videos. See its [README](extension/README.md).

## Project layout

```
ui/                the window (HTML, CSS, JS)
src/app.js         desktop entry: runs the app and opens the window
src/server.js      local server for the window (127.0.0.1 only)
src/core.js        ties League, the intensity engine and the toys together
src/league.js      reads the League Live Client Data API
src/intensity.js   triggers, patterns, heartbeat, base and max
src/toys.js        Buttplug client (buttplug npm v5, Intiface Central 3.x)
src/config.js      defaults and config.json
src/cli.js         console-only version
extension/         Chrome extension (no build step)
build/build-win.js Windows build: esbuild + Node single-executable + icon + UPX
test/              node:test unit tests and a fake Intiface server
```

## License

League Of Buttplug is free software, licensed under the **GNU Affero General Public License v3.0 or later**
(AGPL-3.0-or-later), the same copyleft family as OverStim. See `LICENSE`.

Source code: https://github.com/Vbox29/LeagueOfButtplug.io

The Windows exe also contains third-party software under its own licenses (Node.js, buttplug-js, ws,
eventemitter3). See `THIRD-PARTY-NOTICES.md`.

Not endorsed by Riot Games. League of Legends and its champions are trademarks of Riot Games, Inc.
