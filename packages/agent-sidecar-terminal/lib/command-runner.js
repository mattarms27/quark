const fs = require('fs');

// The same speed as changes of agents that are typed into open files.
const MINIMUM_DURATION = 250;
const MAXIMUM_DURATION = 2000;
const CHARACTERS_PER_SECOND = 300;
const FRAME = 16;
// Leave the complete command on the screen for a moment before it runs.
const DELAY_BEFORE_ENTER = 150;

const POLL_INTERVAL = 50;
// How long a new shell can take to read its configuration.
const STARTUP_TIME = 5000;
// Shells run other programs for a moment between two commands.
const SETTLE_TIME = 500;
// How long a program can take to end before it is asked in a stronger way.
const STOP_TIME = 3000;

// Go to the end of the line and delete all of it.
const CLEAR_LINE = process.platform === 'win32' ? '\x1b' : '\x05\x15';
const INTERRUPT = '\x03';

// Types a command into a shell and runs it.
//
// * `shell` The {Shell}.
// * `command` The command.
// * `cwd` (optional) The folder to run it in.
// * `isUsed` Whether something was entered into the shell before.
// * `confirmStop` Called with the name of the program that is still running, if
//   there is one. Returns a {Promise} for whether to stop it.
module.exports = class CommandRunner {
  constructor({ shell, command, cwd, isUsed, confirmStop }) {
    this.shell = shell;
    this.command = command;
    this.cwd = cwd;
    this.isUsed = isUsed;
    this.confirmStop = confirmStop;
    // Whether what the user types has to be kept out of the shell.
    this.isTyping = false;
  }

  cancel() {
    this.cancelled = true;
    this.isTyping = false;
  }

  // Returns a {Promise} for whether the command was run.
  async run() {
    this.isTyping = true;
    const age = Date.now() - this.shell.startedAt;
    let state = await this.waitUntilReady(
      this.isUsed ? SETTLE_TIME : Math.max(SETTLE_TIME, STARTUP_TIME - age),
    );
    if (state && state.busy) {
      this.isTyping = false;
      if (!(await this.confirmStop(state.program))) return false;
      this.isTyping = true;
      state = await this.stop();
    }
    // A shell that has the terminal but doesn't edit its line looks the same as one
    // that isn't ready, so go ahead. It gets the command when it reads its input.
    if (this.cancelled || !state) return false;
    if (state.busy) {
      throw new Error(`${state.program} could not be stopped.`);
    }

    this.shell.write(CLEAR_LINE);
    await this.type(this.getInput(state.cwd));
    if (this.cancelled) return false;
    await wait(DELAY_BEFORE_ENTER);
    if (this.cancelled) return false;
    this.shell.write('\r');
    this.isTyping = false;
    return true;
  }

  // Returns the last known state, or null if the shell has ended.
  async waitUntilReady(time) {
    const end = Date.now() + time;
    while (!this.cancelled) {
      const state = await this.shell.getState();
      if (!state || state.ready || Date.now() >= end) return state;
      await wait(POLL_INTERVAL);
    }
    return null;
  }

  async stop() {
    let state = await this.waitUntilReady(0);
    if (!state || !state.busy) return state;

    this.shell.write(INTERRUPT);
    state = await this.waitUntilReady(STOP_TIME);
    for (const signal of ['SIGTERM', 'SIGKILL']) {
      if (!state || !state.busy) return state;
      this.shell.signal(state.processGroup, signal);
      state = await this.waitUntilReady(STOP_TIME);
    }
    return state;
  }

  async type(text) {
    // Don't take characters apart that are made of two code units.
    const characters = Array.from(text);
    const duration = Math.min(
      MAXIMUM_DURATION,
      Math.max(
        MINIMUM_DURATION,
        (characters.length / CHARACTERS_PER_SECOND) * 1000,
      ),
    );
    const start = performance.now();
    let typed = 0;
    while (typed < characters.length) {
      await wait(FRAME);
      if (this.cancelled) return;
      const progress = Math.min(1, (performance.now() - start) / duration);
      const target = Math.ceil(characters.length * progress);
      if (target > typed) {
        this.shell.write(characters.slice(typed, target).join(''));
        typed = target;
      }
    }
  }

  // The command, which goes to the right folder first if the shell isn't there.
  getInput(cwd) {
    if (!this.cwd || !cwd || isSameFolder(this.cwd, cwd)) return this.command;
    return `cd '${this.cwd.replace(/'/g, `'\\''`)}' && ${this.command}`;
  }
};

function isSameFolder(a, b) {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch (error) {
    return false;
  }
}

function wait(time) {
  return new Promise((resolve) => setTimeout(resolve, time));
}
