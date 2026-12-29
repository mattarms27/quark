// A folder for Electron's data that is gone after the app has quit. The app can't
// remove it itself, because Chromium writes to it until the very end. So this file is
// also the script of a process that waits for that, even if the app crashes.
//
// It runs in the main process, so it can only use what is built into Node.

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RETRY_INTERVAL = 500;
const MAX_TRIES = 20;

const sleep = (duration) =>
  new Promise((resolve) => setTimeout(resolve, duration));

function create() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quark-larp-mode-'));
  const child = spawn(process.execPath, [__filename, folder], {
    cwd: os.tmpdir(),
    detached: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    // The system closes the pipe when the app is gone.
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.on('error', (error) => {
    console.error('The temporary profile will not be removed:', error.message);
  });
  child.unref();
  return folder;
}

// Chromium's other processes can take a moment longer to quit, and on Windows they
// lock their files until then.
async function remove(folder) {
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    try {
      fs.rmSync(folder, { recursive: true, force: true });
    } catch (error) {
      // Try again.
    }
    await sleep(RETRY_INTERVAL);
    if (!fs.existsSync(folder)) return;
  }
}

function removeAfterExit(folder) {
  for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) {
    process.on(signal, () => {});
  }
  process.stdin.on('close', () => remove(folder));
  process.stdin.on('error', () => {});
  process.stdin.resume();
}

if (require.main === module) removeAfterExit(process.argv[2]);

module.exports = { create };
