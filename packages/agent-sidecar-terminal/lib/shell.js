const { Task } = require('atom');

// A shell running in a pseudoterminal. That lives in a process of its own, so that
// it can't take the window down and ends whenever the window does.
module.exports = class Shell {
  constructor({ cwd, onData, onExit }) {
    this.cwd = cwd;
    this.onData = onData;
    this.onExit = onExit;
    this.stateRequests = new Map();
    this.lastRequestId = 0;
  }

  start(cols, rows) {
    if (this.started) return;
    this.started = true;
    this.startedAt = Date.now();

    this.task = new Task(require.resolve('./shell-process'));
    this.task.on('shell:data', (data) =>
      this.onData(data, () => this.send('acknowledge', data.length)),
    );
    this.task.on('shell:state', (id, state) => this.resolveState(id, state));
    this.task.on('shell:exit', (result) => {
      this.kill();
      this.onExit(result);
    });
    this.task.start({ cwd: this.cwd, cols, rows });
  }

  write(data) {
    this.send('write', data);
  }

  resize(cols, rows) {
    this.send('resize', cols, rows);
  }

  // Ask what the shell is doing. `shell-state.js` describes the answer, which is
  // null if the shell isn't running.
  getState() {
    return new Promise((resolve) => {
      if (!this.task) return resolve(null);
      const id = ++this.lastRequestId;
      this.stateRequests.set(id, resolve);
      this.send('getState', id);
    });
  }

  resolveState(id, state) {
    const resolve = this.stateRequests.get(id);
    this.stateRequests.delete(id);
    if (resolve) resolve(state);
  }

  // Send a signal to the program that is running in the shell.
  signal(processGroup, signal) {
    this.send('signal', processGroup, signal);
  }

  kill() {
    if (!this.task) return;
    this.task.terminate();
    this.task = null;
    for (const id of this.stateRequests.keys()) this.resolveState(id, null);
  }

  send(event, ...args) {
    if (this.task) this.task.send({ event, args });
  }
};
