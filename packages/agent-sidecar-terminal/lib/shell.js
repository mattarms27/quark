const { Task } = require('atom');

// A shell running in a pseudoterminal. That lives in a process of its own, so that
// it can't take the window down and ends whenever the window does.
module.exports = class Shell {
  constructor({ cwd, onData, onExit }) {
    this.cwd = cwd;
    this.onData = onData;
    this.onExit = onExit;
  }

  start(cols, rows) {
    if (this.started) return;
    this.started = true;

    this.task = new Task(require.resolve('./shell-process'));
    this.task.on('shell:data', data =>
      this.onData(data, () => this.send('acknowledge', data.length))
    );
    this.task.on('shell:exit', result => {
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

  kill() {
    if (!this.task) return;
    this.task.terminate();
    this.task = null;
  }

  send(event, ...args) {
    if (this.task) this.task.send({ event, args });
  }
};
