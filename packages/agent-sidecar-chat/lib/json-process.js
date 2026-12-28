const { execFile, spawn } = require('child_process');
const { Emitter } = require('atom');
const { getEnvironment } = require('./environment');

// A command that exchanges messages with this one, one JSON object per line.
//
// Subclasses implement `receive(message)`.
module.exports = class JsonProcess {
  constructor({ command, args, cwd, name }) {
    this.emitter = new Emitter();
    this.requests = new Map();
    this.nextRequestId = 1;
    this.errorOutput = '';
    this.name = name;

    if (!command) {
      throw Object.assign(new Error(`${name} is not installed.`), {
        code: 'ENOENT',
      });
    }
    this.child = spawn(command, args, {
      cwd,
      env: getEnvironment(),
      stdio: 'pipe',
    });

    let incomplete = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (data) => {
      const lines = (incomplete + data).split('\n');
      incomplete = lines.pop();
      for (const line of lines) this.receiveLine(line);
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (data) => {
      this.errorOutput = (this.errorOutput + data).slice(-2000);
    });
    // Writing fails if the process has just ended, which is reported by `close`.
    this.child.stdin.on('error', () => {});
    this.child.on('error', (error) => this.didExit(error.message));
    this.child.on('close', (code) =>
      this.didExit(
        this.errorOutput.trim() || `${name} exited with code ${code}.`,
      ),
    );
  }

  // Called with every message that is not an answer or a question.
  onMessage(callback) {
    return this.emitter.on('message', callback);
  }

  // Called with requests from the process. They have an `id` to answer them with.
  onRequest(callback) {
    return this.emitter.on('request', callback);
  }

  // Called with the id of a request that needs no answer anymore.
  onCancelRequest(callback) {
    return this.emitter.on('cancel-request', callback);
  }

  // Called when the process ends, unless that was because of {::kill}.
  onExit(callback) {
    return this.emitter.on('exit', callback);
  }

  receiveLine(line) {
    if (this.exited) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch (error) {
      return; // Not meant for us.
    }
    this.receive(message);
  }

  send(message) {
    if (!this.exited) this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  // Send a request, which `buildMessage` creates from its id.
  //
  // Returns a {Promise} for the answer.
  sendRequest(buildMessage) {
    return new Promise((resolve, reject) => {
      if (this.exited) {
        reject(new Error(`${this.name} is not running.`));
        return;
      }
      const id = this.nextRequestId++;
      const message = buildMessage(id);
      this.requests.set(id, { resolve, reject });
      this.send(message);
    });
  }

  kill() {
    if (this.exited) return;
    this.killed = true;
    this.didExit();
    this.child.kill();
  }

  // Let the process do what it was told and end by itself.
  end() {
    if (this.exited) return;
    this.killed = true;
    this.didExit();
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill(), 2000);
    this.child.on('close', () => clearTimeout(timer));
  }

  didExit(reason) {
    if (this.exited) return;
    this.exited = true;
    for (const { reject } of this.requests.values()) {
      reject(new Error(`${this.name} has ended.`));
    }
    this.requests.clear();
    if (!this.killed) this.emitter.emit('exit', reason);
    this.emitter.dispose();
  }
};

// Run a command that ends by itself.
//
// Returns a {Promise} for its output, which is rejected with what the command
// complained about.
module.exports.run = ({ command, args, cwd, name }) =>
  new Promise((resolve, reject) => {
    if (!command) {
      reject(new Error(`${name} is not installed.`));
      return;
    }
    execFile(
      command,
      args,
      { cwd, env: getEnvironment(), timeout: 30000 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error((stderr || stdout).trim() || error.message));
        } else {
          resolve(stdout);
        }
      },
    );
  });
