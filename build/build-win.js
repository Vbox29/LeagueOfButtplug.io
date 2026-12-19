// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Vbox29 and League Of Buttplug contributors
'use strict';
// Builds dist/League Of Buttplug/League Of Buttplug.exe: one small exe, from any OS.
//
// 1. esbuild bundles the app and its UI files into one script.
// 2. Node's own "single executable application" feature turns it into a blob.
// 3. A Windows Node binary (same version as the Node running this script) gets the Neeko icon,
//    version info and the Windows GUI subsystem (no console window), then the blob is injected.
// 4. UPX compresses the exe (skip with --no-upx).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');
const WORK = path.join(ROOT, 'build', '.work');
const OUT_DIR = path.join(ROOT, 'dist', pkg.productName);
const EXE = path.join(OUT_DIR, `${pkg.productName}.exe`);
const NODE_VERSION = process.version;
const bin = (name) => path.join(ROOT, 'node_modules', '.bin', name + (process.platform === 'win32' ? '.cmd' : ''));
const run = (cmd, args) =>
  execFileSync(cmd, args, { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '' }, shell: process.platform === 'win32' && cmd.endsWith('.cmd') });

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Embed UI files and bundle.
  const embed = {};
  for (const f of ['index.html', 'style.css', 'renderer.js', 'lob.js', 'manifest.json', '../assets/icon.png', '../assets/icon.ico']) {
    embed[f] = fs.readFileSync(path.join(ROOT, 'ui', f)).toString('base64');
  }
  const embedFile = path.join(ROOT, 'src', 'ui-embed.json');
  fs.writeFileSync(embedFile, JSON.stringify(embed));
  try {
    run(bin('esbuild'), [path.join(ROOT, 'src', 'app.js'), '--bundle', '--platform=node', '--target=node22', '--format=cjs', `--outfile=${path.join(WORK, 'app.js')}`, '--log-level=warning']);
  } finally {
    fs.rmSync(embedFile, { force: true });
  }

  // 2. SEA blob.
  const seaConfig = path.join(WORK, 'sea-config.json');
  fs.writeFileSync(seaConfig, JSON.stringify({ main: path.join(WORK, 'app.js'), output: path.join(WORK, 'sea.blob'), disableExperimentalSEAWarning: true }));
  run(process.execPath, ['--experimental-sea-config', seaConfig]);

  // 3. node.exe with icon + GUI subsystem, then inject.
  const nodeExe = await getNodeExe();
  fs.copyFileSync(nodeExe, EXE);
  await setIconAndVersion(EXE, path.join(ROOT, 'assets', 'icon.ico'));
  setGuiSubsystem(EXE);
  run(bin('postject'), [EXE, 'NODE_SEA_BLOB', path.join(WORK, 'sea.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2']);

  // 4. Compress.
  if (!process.argv.includes('--no-upx')) {
    try {
      run('upx', ['--best', '--lzma', '-q', EXE]);
    } catch (e) {
      console.warn('UPX not available, exe left uncompressed:', e.message);
    }
  }

  for (const f of ['README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md']) fs.copyFileSync(path.join(ROOT, f), path.join(OUT_DIR, f));
  fs.writeFileSync(path.join(OUT_DIR, 'Simulate.bat'), `@echo off\r\nstart "" "%~dp0${pkg.productName}.exe" --simulate\r\n`);
  console.log('Built', EXE, (fs.statSync(EXE).size / 1e6).toFixed(1) + ' MB');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Get a Windows Node binary matching this Node version (cached in build/.work).
// First choice: the slimmed-down build published by the pkg project (57 MB vs 88 MB, ~15 MB after UPX).
// Fallback: the official node.exe from nodejs.org.
async function getNodeExe() {
  if (process.env.LOB_NODE_EXE) return process.env.LOB_NODE_EXE;
  const sources = [
    [`node-${NODE_VERSION}-win-x64-slim.exe`, `https://github.com/yao-pkg/pkg-fetch/releases/download/v3.6/node-${NODE_VERSION}-win-x64`],
    [`node-${NODE_VERSION}-win-x64.exe`, `https://nodejs.org/dist/${NODE_VERSION}/win-x64/node.exe`],
  ];
  for (const [name, url] of sources) {
    const file = path.join(WORK, name);
    if (fs.existsSync(file)) return file;
    console.log('Downloading', url);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      return file;
    } catch (e) {
      console.warn(`  failed (${e.message})`);
    }
  }
  throw new Error('Could not download a Windows Node binary for ' + NODE_VERSION);
}

async function setIconAndVersion(exePath, icoPath) {
  const R = await import('resedit');
  const { NtExecutable, NtExecutableResource, Resource, Data } = R.default || R;
  // ignoreCert drops node.exe's signature, which would be invalid after editing anyway.
  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);
  const ico = Data.IconFile.from(fs.readFileSync(icoPath));
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, ico.icons.map((i) => i.data));
  const [vi] = Resource.VersionInfo.fromEntries(res.entries);
  if (vi) {
    for (const l of vi.getAllLanguagesForStringValues()) {
      vi.setStringValues(l, {
        ProductName: pkg.productName,
        FileDescription: pkg.productName,
        CompanyName: 'League Of Buttplug contributors',
        LegalCopyright: 'Copyright (C) 2026 Vbox29. AGPL-3.0-or-later',
        OriginalFilename: `${pkg.productName}.exe`,
        InternalName: pkg.productName,
      });
    }
    const [a, b, c] = pkg.version.split('.').map(Number);
    vi.setFileVersion(a, b, c, 0);
    vi.setProductVersion(a, b, c, 0);
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}

function setGuiSubsystem(exePath) {
  const fd = fs.openSync(exePath, 'r+');
  const head = Buffer.alloc(4096);
  fs.readSync(fd, head, 0, 4096, 0);
  const pe = head.readUInt32LE(0x3c);
  const b = Buffer.alloc(2);
  b.writeUInt16LE(2); // IMAGE_SUBSYSTEM_WINDOWS_GUI
  fs.writeSync(fd, b, 0, 2, pe + 24 + 68); // OptionalHeader.Subsystem
  fs.closeSync(fd);
}
