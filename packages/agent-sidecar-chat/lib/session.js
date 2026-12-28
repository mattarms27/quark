const { Emitter } = require('atom');

const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);

// A conversation with an agent.
//
// Subclasses talk to an agent and turn what it says into what the chat displays,
// so that the views are the same for every agent:
//
// * `items` is what has been said and done, in order. Every item has an `id` and
//   a `type`, which is one of
//   * `user` and `text`: a message, with its `text` in Markdown,
//   * `thinking`: like `text`,
//   * `tool`: something that was done, with a `name` and `input` like those of
//     Claude Code, a `status` (`writing`, `running`, `done` or `failed`), `output`
//     and `patch`,
//   * `request`: a question to the user, with a `kind` (`permission`, `plan` or
//     `question`) and an `answer` once there is one,
//   * `notice`: anything else to tell the user, with a `level`.
// * `state` is everything else: whether the agent is working, the models to choose
//   from, the size of the context and so on.
//
// A subclass has these static properties:
//
// * `id` and `label` identify the agent.
// * `installHint` says how to get it, and `signInCommand` how to sign in.
// * `trustNotice` says what it can do in a folder.
// * `warning` (optional) An {Object} with a `title`, `message` and `confirmLabel`
//   to show before the agent is used.
// * `getCommand()` returns the path of its command, if it is installed.
// * `listModels({ cwd })` returns a {Promise} for its models.
//
// It implements the methods that this one calls but doesn't have, and the ones that
// the panels use. `state.features` says what differs between agents:
//
// * `compactAt` Whether `setCompactAt` exists.
// * `defaultEffort` Whether the effort can be left to the agent.
// * `mcpScopes` Where MCP servers can be added, as pairs of a value and a label.
module.exports = class Session {
  constructor({ cwd, items = [], sessionId = null, settings = {} }) {
    this.emitter = new Emitter();
    this.cwd = cwd;
    this.sessionId = sessionId;
    this.items = items;
    this.nextItemId = items.length;
    this.tools = new Map();
    this.state = {
      status: 'stopped', // starting, ready, working or failed
      activity: null,
      error: null,
      models: [],
      commands: [],
      modes: [],
      mode: null,
      account: null,
      model: settings.model || null,
      effort: settings.effort || null,
      efforts: [],
      compactAt: settings.compactAt || null,
      context: null,
      features: {},
    };
  }

  destroy() {
    this.stopProcess();
    this.emitter.dispose();
  }

  // Called with an item that was added or changed.
  onDidChangeItem(callback) {
    return this.emitter.on('did-change-item', callback);
  }

  onDidChangeState(callback) {
    return this.emitter.on('did-change-state', callback);
  }

  // Called with the path of a file that was just changed and the item for it.
  onDidEditFile(callback) {
    return this.emitter.on('did-edit-file', callback);
  }

  serialize() {
    return {
      agent: this.constructor.id,
      cwd: this.cwd,
      sessionId: this.sessionId,
      items: this.items.slice(-300).map((item) => {
        if (item.type === 'request' && !item.answer) {
          return { ...item, answer: 'Not answered', suggestions: undefined };
        }
        const unfinished =
          item.status === 'running' || item.status === 'writing';
        return unfinished ? { ...item, status: 'failed' } : item;
      }),
    };
  }

  isRunning() {
    return Boolean(this.process);
  }

  // Start the agent, which continues the conversation if there is one. It doesn't
  // do anything until {::send} is called.
  async start() {
    if (this.process) return;
    this.setState({
      status: 'starting',
      error: null,
      code: null,
      activity: null,
    });

    let process;
    try {
      process = this.launch();
    } catch (error) {
      this.setState({
        status: 'failed',
        error: error.message,
        code: error.code,
      });
      return;
    }
    this.process = process;
    process.onMessage((message) => this.handleMessage(message));
    process.onRequest((request) => this.handleRequest(request));
    process.onCancelRequest((id) => this.cancelRequest(id));
    process.onExit((reason) => this.processDidExit(reason));

    this.ready = this.initialize(process);
    try {
      await this.ready;
    } catch (error) {
      // If the process ended, that says why.
      if (this.process === process) this.initializationDidFail(error);
      return;
    }
    if (this.process === process && this.state.status === 'starting') {
      this.setState({ status: 'ready' });
    }
  }

  initializationDidFail(error) {
    this.stopProcess();
    this.setState({ status: 'failed', error: error.message });
  }

  stopProcess() {
    if (!this.process) return;
    this.process.kill();
    this.process = null;
    this.finishTurn();
  }

  // Start the agent again to make it read its configuration.
  async restart() {
    this.stopProcess();
    await this.start();
  }

  processDidExit(reason) {
    this.process = null;
    this.finishTurn();
    this.setState({ status: 'failed', error: reason, activity: null });
  }

  /*
  Section: What the user can do
  */

  async send(text) {
    this.addItem({ type: 'user', text });
    if (!this.process) this.start();
    if (!this.process) return;

    this.setState({ status: 'working', activity: null });
    await this.prompt(text);
  }

  async interrupt() {
    if (this.state.status !== 'working' || !this.process) return;
    this.interrupted = true;
    this.setState({ activity: 'Stopping' });
    for (const item of this.items) {
      if (item.type === 'request' && !item.answer) {
        this.answer(item, {
          answer: 'Stopped',
          stopped: true,
          message: 'The user stopped you.',
        });
      }
    }
    await this.cancelTurn();
  }

  // Do something whose only effect is on the agent, and show if that fails.
  async control(callback) {
    if (!this.process) return;
    try {
      await callback();
    } catch (error) {
      if (this.process) this.addNotice('error', error.message);
    }
  }

  // Answer an item of the type `request`.
  //
  // * `answer` A {String} to remember what was answered.
  // * `allow` (optional) Whether the agent may go ahead.
  // * `always` (optional) Whether that is also the answer from now on.
  // * `mode` (optional) How to go on after a plan was accepted.
  // * `answers` (optional) For every question an {Object} with the `selected`
  //   options and `other` text.
  // * `message` (optional) What to tell the agent if it may not go ahead.
  answer(item, { answer, ...response }) {
    if (item.answer || !this.process) return;
    this.updateItem(item, { answer });
    this.setState({ activity: null });
    this.respond(item, response);
  }

  cancelRequest(id) {
    const item = this.items.find(
      ({ requestId, answer }) => requestId === id && !answer,
    );
    if (item) this.updateItem(item, { answer: 'No longer needed' });
  }

  /*
  Section: Items and state
  */

  // Nothing is in progress anymore.
  finishTurn() {
    for (const item of this.items) {
      if (item.streaming) this.updateItem(item, { streaming: false });
      if (item.status === 'running' || item.status === 'writing') {
        this.updateItem(item, { status: 'failed' });
      }
      if (item.type === 'request' && !item.answer) {
        this.updateItem(item, { answer: 'No longer needed' });
      }
    }
  }

  addTool({ id, name, input }, status) {
    const item = this.addItem({
      type: 'tool',
      name,
      input: input || {},
      status,
    });
    this.tools.set(id, item);
    return item;
  }

  addNotice(level, text) {
    this.addItem({ type: 'notice', level, text });
  }

  addSignInNotice() {
    this.addItem({
      type: 'notice',
      level: 'login',
      text: `${this.constructor.label} is not signed in.`,
      command: this.constructor.signInCommand,
    });
  }

  addItem(item) {
    item.id = this.nextItemId++;
    this.items.push(item);
    this.emitter.emit('did-change-item', item);
    return item;
  }

  updateItem(item, changes) {
    Object.assign(item, changes);
    this.emitter.emit('did-change-item', item);
  }

  setState(changes) {
    Object.assign(this.state, changes);
    this.emitter.emit('did-change-state', this.state);
  }

  // Say how a tool that changes files has changed them.
  didEditFile(path, item) {
    this.emitter.emit('did-edit-file', { path, item });
  }
};

function formatTokens(count) {
  return count < 1000 ? String(count) : `${Math.round(count / 1000)}k`;
}

// Split a command into words, the way a shell does for plain words and quotes.
function splitCommand(command) {
  const words = command.match(/(?:[^\s"']|"[^"]*"|'[^']*')+/g) || [];
  return words.map((word) =>
    word.replace(/"([^"]*)"|'([^']*)'/g, (_, double, single) =>
      double === undefined ? single : double,
    ),
  );
}

module.exports.EDIT_TOOLS = EDIT_TOOLS;
module.exports.formatTokens = formatTokens;
module.exports.splitCommand = splitCommand;
