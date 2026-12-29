// Puts a new version of the app in the place of the old one, once that has quit.
//
// This runs in a process of its own, with the new version as its Node. It is copied
// out of the app that it replaces, so it can only use what is built into Node.

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const QUIT_TIMEOUT = 60 * 1000;
const RETRY_TIMEOUT = 10 * 1000;

const sleep = (duration) =>
  new Promise((resolve) => setTimeout(resolve, duration));

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

async function waitForExit(pid) {
  const deadline = Date.now() + QUIT_TIMEOUT;
  while (isRunning(pid)) {
    if (Date.now() > deadline) throw new Error('Quark did not quit in time.');
    await sleep(100);
  }
}

// On Windows, files stay locked for a moment after the app has quit.
async function rename(from, to) {
  const deadline = Date.now() + RETRY_TIMEOUT;
  for (;;) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      const isLocked =
        process.platform === 'win32' &&
        ['EACCES', 'EBUSY', 'EPERM'].includes(error.code);
      if (!isLocked || Date.now() > deadline) throw error;
      await sleep(200);
    }
  }
}

// Move the new version next to the old one, so that replacing it only takes two
// renames, which can't stop halfway through the files.
function bringOver(from, to) {
  // Windows doesn't move a folder with a running program, and that is this one.
  if (process.platform !== 'win32') {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
    }
  }
  fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
}

const remove = (folder) =>
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });

async function replaceApp({ pid, source, target }) {
  const folder = path.dirname(target);
  const name = path.basename(target);
  const next = path.join(folder, `.${name}.new`);
  const previous = path.join(folder, `.${name}.old`);

  await waitForExit(pid);
  remove(next);
  remove(previous);
  try {
    bringOver(source, next);
    await rename(target, previous);
    try {
      await rename(next, target);
    } catch (error) {
      await rename(previous, target);
      throw error;
    }
  } catch (error) {
    remove(next);
    throw error;
  }

  try {
    remove(previous);
  } catch (error) {
    // The update itself worked. This is tried again with the next one.
  }
}

function openApp({ target, executable, args, env }) {
  // The app gets the environment of this process, also through `open`.
  const environment = { ...process.env, ...env };
  delete environment.ELECTRON_RUN_AS_NODE;
  if (process.platform === 'darwin') {
    spawnSync('/usr/bin/open', ['-n', target, '--args', ...args], {
      env: environment,
    });
    return;
  }
  spawn(path.join(target, executable), args, {
    cwd: path.dirname(target),
    detached: true,
    env: environment,
    stdio: 'ignore',
  }).unref();
}

async function main(options) {
  // Logging out ends all processes, but this is almost done.
  for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
    process.on(signal, () => {});
  }

  const result = { version: options.version };
  try {
    await replaceApp(options);
  } catch (error) {
    result.error = error.message;
  }
  fs.writeFileSync(options.resultPath, JSON.stringify(result));
  if (options.reopen) openApp(options.reopen);
}

main(JSON.parse(process.argv[2]));
