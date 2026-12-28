'use strict';

// Prepares a folder with everything that belongs into the app, and nothing else.
//
// This is done with a copy, because the dependencies differ from the ones for
// development: there are fewer, and they can be for another processor.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { electronVersion } = require('../../package.json');

const root = path.resolve(__dirname, '..', '..');

const APP_FILES = [
  'LICENSE.md',
  'exports',
  'keymaps',
  'menus',
  'package.json',
  'dot-quark',
  'packages',
  'quark.sh',
  'src',
  'static',
];
// These are only needed to install the dependencies.
const INSTALL_FILES = ['patches', 'pnpm-lock.yaml', 'pnpm-workspace.yaml'];

// `@electron/remote` asks for this npm package, which only downloads Electron. The
// app is made from a copy of Electron already.
const ELECTRON_DOWNLOADER = [
  'electron',
  '@electron/get',
  '@electron-internal/extract-zip',
];

const TESTS_AND_DEPENDENCIES =
  /^packages[\\/][^\\/]+[\\/](spec|test|node_modules)$/;

// What compiling native modules needs or leaves behind.
const BUILD_FOLDERS = /^(\.deps|obj|obj\.target|node_gyp_bins)$/;
const BUILD_FILES =
  /\.(c|cc|cpp|h|hh|hpp|m|mm|o|obj|a|lib|pdb|iobj|ipdb|exp|gyp|gypi|vcxproj|filters|tlog)$/;

exports.createAppFolder = (folder, { platform, arch, onStep }) => {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });

  onStep('Copying the editor');
  for (const name of [...APP_FILES, ...INSTALL_FILES]) {
    fs.cpSync(path.join(root, name), path.join(folder, name), {
      recursive: true,
      filter: (source) =>
        !TESTS_AND_DEPENDENCIES.test(path.relative(root, source)),
    });
  }

  onStep('Installing dependencies');
  run(
    'pnpm',
    [
      'install',
      '--prod',
      '--frozen-lockfile',
      '--prefer-offline',
      `--os=${platform}`,
      `--cpu=${arch}`,
    ],
    // On Windows, pnpm is a script that only a shell can run.
    { cwd: folder, shell: process.platform === 'win32' },
  );

  onStep(`Compiling native modules for ${arch}`);
  run(
    process.execPath,
    [
      path.join(root, 'node_modules', '@electron', 'rebuild', 'lib', 'cli.js'),
      '--force',
      '--build-from-source',
      '--version',
      electronVersion,
      '--arch',
      arch,
      '--module-dir',
      folder,
      '--jobs',
      String(Math.max(1, os.cpus().length - 2)),
    ],
    { cwd: folder },
  );

  onStep('Removing what is only needed to build it');
  moveBundledPackages(folder);
  for (const name of INSTALL_FILES) {
    fs.rmSync(path.join(folder, name), { recursive: true, force: true });
  }
  for (const name of ELECTRON_DOWNLOADER) {
    fs.rmSync(path.join(folder, 'node_modules', name), {
      recursive: true,
      force: true,
    });
  }
  removeBuildFiles(path.join(folder, 'node_modules'), { platform, arch });
};

// The editor looks for bundled packages in `node_modules`, where they are links to
// `packages`. Put them there, so that the app has no links.
function moveBundledPackages(folder) {
  const modules = path.join(folder, 'node_modules');
  const packages = path.join(folder, 'packages');
  for (const name of fs.readdirSync(packages)) {
    const link = path.join(modules, name);
    if (!fs.lstatSync(link).isSymbolicLink()) {
      throw new Error(`Expected ${link} to be a link to a bundled package.`);
    }
    fs.unlinkSync(link);
    fs.renameSync(path.join(packages, name), link);
  }
  fs.rmdirSync(packages);
}

function removeBuildFiles(folder, target) {
  const { platform, arch } = target;
  const parent = path.basename(folder);
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const { name } = entry;
    const file = path.join(folder, name);
    const isUnused = entry.isDirectory()
      ? name === '.bin' ||
        (parent === 'Release' && BUILD_FOLDERS.test(name)) ||
        // A copy of the compiled module that @electron/rebuild keeps.
        (parent === 'bin' && name.startsWith(`${platform}-${arch}-`)) ||
        (parent === 'prebuilds' && name !== `${platform}-${arch}`)
      : BUILD_FILES.test(name);
    if (isUnused) {
      fs.rmSync(file, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      removeBuildFiles(file, target);
    }
  }
}

function run(command, args, options) {
  const { status, error } = spawnSync(command, args, {
    stdio: 'inherit',
    ...options,
  });
  if (error) throw error;
  if (status !== 0) {
    throw new Error(`${path.basename(command)} ${args[0]} failed.`);
  }
}

exports.run = run;
