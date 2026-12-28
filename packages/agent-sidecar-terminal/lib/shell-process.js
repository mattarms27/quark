const fs = require('fs');
const os = require('os');
const { getShellState } = require('./shell-state');

// Stop reading from the shell while this many characters haven't been displayed,
// so that a command with endless output can't use up all memory.
const MAXIMUM_PENDING = 500000;
const BATCH_INTERVAL = 5;

module.exports = function ({ cwd, cols, rows }) {
  this.async();

  // The window was closed, reloaded or has crashed.
  process.on('disconnect', () => process.exit());

  let shell;
  try {
    const pty = require('node-pty');
    shell = pty.spawn(getShell(), process.platform === 'darwin' ? ['-l'] : [], {
      name: 'xterm-256color',
      cwd: cwd && fs.existsSync(cwd) ? cwd : os.homedir(),
      env: getEnvironment(),
      cols,
      rows,
    });
  } catch (error) {
    emit('shell:exit', { error: error.message });
    return;
  }

  let output = '';
  let pending = 0;
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (output) emit('shell:data', output);
    output = '';
  };

  shell.onData((data) => {
    output += data;
    pending += data.length;
    if (pending > MAXIMUM_PENDING) shell.pause();
    if (!timer) timer = setTimeout(flush, BATCH_INTERVAL);
  });
  shell.onExit(({ exitCode }) => {
    flush();
    emit('shell:exit', { exitCode });
  });

  const handlers = {
    write: (data) => shell.write(data),
    resize: (cols, rows) => shell.resize(cols, rows),
    acknowledge: (length) => {
      pending -= length;
      if (pending < MAXIMUM_PENDING / 2) shell.resume();
    },
    getState: async (id) => emit('shell:state', id, await getShellState(shell)),
    signal: (processGroup, signal) => {
      try {
        process.kill(-processGroup, signal);
      } catch (error) {
        // It has ended already.
      }
    },
  };
  process.on('message', ({ event, args }) => {
    if (handlers[event]) handlers[event](...args);
  });
};

function getShell() {
  if (process.platform === 'win32') return 'powershell.exe';
  return process.env.SHELL || '/bin/sh';
}

// The environment of the editor, without what the editor and `pnpm start` added.
function getEnvironment() {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (
      !/^(ATOM_|ELECTRON_|npm_|NODE_(ENV|PATH)$|INIT_CWD$|userAgent$)/.test(
        name,
      )
    ) {
      env[name] = value;
    }
  }
  return {
    ...env,
    COLORTERM: 'truecolor',
    TERM_PROGRAM: 'Quark',
  };
}
