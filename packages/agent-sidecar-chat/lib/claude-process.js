const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { Emitter } = require('atom');

// Runs the `claude` command that is installed on this computer and exchanges
// messages with it, one JSON object per line.
//
// Besides the messages of a conversation there are control requests, which both
// sides can send and which are answered by a control response with the same id.
module.exports = class ClaudeProcess {
  constructor({ cwd, args }) {
    this.emitter = new Emitter();
    this.requests = new Map();
    this.nextRequestId = 1;
    this.errorOutput = '';

    const command = findClaude();
    if (!command) {
      throw Object.assign(new Error('Claude Code is not installed.'), {
        code: 'ENOENT'
      });
    }

    this.child = spawn(
      command,
      [
        '--print',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--include-partial-messages',
        '--verbose',
        '--permission-prompt-tool',
        'stdio',
        ...args
      ],
      { cwd, env: getEnvironment(), stdio: 'pipe' }
    );

    let incomplete = '';
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', data => {
      const lines = (incomplete + data).split('\n');
      incomplete = lines.pop();
      for (const line of lines) this.receive(line);
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', data => {
      this.errorOutput = (this.errorOutput + data).slice(-2000);
    });
    // Writing fails if the process has just ended, which is reported by `close`.
    this.child.stdin.on('error', () => {});
    this.child.on('error', error => this.didExit(error.message));
    this.child.on('close', code =>
      this.didExit(
        this.errorOutput.trim() || `Claude Code exited with code ${code}.`
      )
    );
  }

  // Called with every message of the conversation.
  onMessage(callback) {
    return this.emitter.on('message', callback);
  }

  // Called with control requests from Claude. Answer them with {::respond}.
  onRequest(callback) {
    return this.emitter.on('request', callback);
  }

  // Called with the id of a control request that needs no answer anymore.
  onCancelRequest(callback) {
    return this.emitter.on('cancel-request', callback);
  }

  // Called when the process ends, unless that was because of {::kill}.
  onExit(callback) {
    return this.emitter.on('exit', callback);
  }

  receive(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch (error) {
      return; // Not meant for us.
    }

    if (message.type === 'control_response') {
      const { request_id: id, subtype, response, error } = message.response;
      const request = this.requests.get(id);
      if (!request) return;
      this.requests.delete(id);
      if (subtype === 'error') {
        request.reject(new Error(error));
      } else {
        request.resolve(response || {});
      }
    } else if (message.type === 'control_request') {
      this.emitter.emit('request', {
        id: message.request_id,
        ...message.request
      });
    } else if (message.type === 'control_cancel_request') {
      this.emitter.emit('cancel-request', message.request_id);
    } else if (message.type !== 'keep_alive') {
      this.emitter.emit('message', message);
    }
  }

  send(message) {
    if (!this.exited) this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  // Send a control request.
  //
  // Returns a {Promise} for the response.
  request(request) {
    return new Promise((resolve, reject) => {
      if (this.exited) {
        reject(new Error('Claude Code is not running.'));
        return;
      }
      const id = `quark-${this.nextRequestId++}`;
      this.requests.set(id, { resolve, reject });
      this.send({ type: 'control_request', request_id: id, request });
    });
  }

  respond(id, response) {
    this.send({
      type: 'control_response',
      response: { subtype: 'success', request_id: id, response }
    });
  }

  respondWithError(id, error) {
    this.send({
      type: 'control_response',
      response: { subtype: 'error', request_id: id, error }
    });
  }

  kill() {
    if (this.exited) return;
    this.killed = true;
    this.didExit();
    this.child.kill();
  }

  didExit(reason) {
    if (this.exited) return;
    this.exited = true;
    for (const { reject } of this.requests.values()) {
      reject(new Error('Claude Code has ended.'));
    }
    this.requests.clear();
    if (!this.killed) this.emitter.emit('exit', reason);
    this.emitter.dispose();
  }

  // Run a command such as `claude mcp add`.
  //
  // Returns a {Promise} that is rejected with what the command complained about.
  static run(args, { cwd }) {
    return new Promise((resolve, reject) => {
      const command = findClaude();
      if (!command) {
        reject(new Error('Claude Code is not installed.'));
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
        }
      );
    });
  }
};

function findClaude() {
  const configured = atom.config.get('agent-sidecar-chat.claudePath');
  if (configured) return configured.replace(/^~(?=\/)/, os.homedir());

  const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const directories = [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(os.homedir(), '.local', 'bin'),
    path.join(os.homedir(), '.claude', 'local'),
    '/opt/homebrew/bin',
    '/usr/local/bin'
  ];
  return directories
    .filter(directory => path.isAbsolute(directory))
    .map(directory => path.join(directory, name))
    .find(file => {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch (error) {
        return false;
      }
    });
}

// The environment of the editor, without what the editor and `pnpm start` added.
function getEnvironment() {
  const hidden = [
    /^(ATOM_|ELECTRON_|npm_|NODE_(ENV|PATH|OPTIONS)$|INIT_CWD$)/
  ];
  if (!atom.config.get('agent-sidecar-chat.useApiKey')) {
    hidden.push(/^ANTHROPIC_(API_KEY|AUTH_TOKEN)$/);
  }
  // The editor was started from a session of Claude Code, which left its state.
  if (process.env.CLAUDECODE) {
    hidden.push(/^(CLAUDECODE$|CLAUDE_(?!CONFIG_DIR$|CODE_USE_)|AI_AGENT$)/);
  }
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !hidden.some(pattern => pattern.test(name))
    )
  );
}
