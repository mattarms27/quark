const { Emitter } = require('atom');
const ClaudeProcess = require('./claude-process');
const parsePartialStrings = require('./partial-json');

const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);

// A conversation with Claude Code.
//
// This turns the messages of Claude Code into what the chat displays, so that
// the views don't have to know about them:
//
// * `items` is what has been said and done, in order. Every item has an `id` and
//   a `type`, which is one of
//   * `user` and `text`: a message, with its `text` in Markdown,
//   * `thinking`: like `text`,
//   * `tool`: something that was done, with a `name`, `input`, `status`
//     (`writing`, `running`, `done` or `failed`), `output` and `patch`,
//   * `request`: a question to the user, with a `kind` (`permission`, `plan` or
//     `question`) and an `answer` once there is one,
//   * `notice`: anything else to tell the user, with a `level`.
// * `state` is everything else: whether the agent is working, the models to choose
//   from, the size of the context and so on.
module.exports = class ClaudeSession {
  constructor({ cwd, items = [], sessionId = null, settings = {} }) {
    this.emitter = new Emitter();
    this.cwd = cwd;
    this.sessionId = sessionId;
    this.items = items;
    this.nextItemId = items.length;
    this.tools = new Map();
    this.streams = new Map();
    this.state = {
      status: 'stopped', // starting, ready, working or failed
      activity: null,
      error: null,
      models: [],
      commands: [],
      account: null,
      model: settings.model || 'default',
      effort: settings.effort || null,
      compactAt: settings.compactAt || null,
      mode: 'default',
      context: null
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

  // Called with the path of a file that was just changed.
  onDidEditFile(callback) {
    return this.emitter.on('did-edit-file', callback);
  }

  serialize() {
    return {
      cwd: this.cwd,
      sessionId: this.sessionId,
      items: this.items.slice(-300).map(item => {
        if (item.type === 'request' && !item.answer) {
          return { ...item, answer: 'Not answered', suggestions: undefined };
        }
        const unfinished =
          item.status === 'running' || item.status === 'writing';
        return unfinished ? { ...item, status: 'failed' } : item;
      })
    };
  }

  isRunning() {
    return Boolean(this.process);
  }

  // Start Claude Code, which continues the conversation if there is one. It
  // doesn't do anything until {::send} is called.
  async start() {
    if (this.process) return;
    this.setState({ status: 'starting', error: null, activity: null });

    const { model, effort, compactAt, mode } = this.state;
    const settings = {};
    if (effort) settings.effortLevel = effort;
    if (compactAt) settings.autoCompactWindow = compactAt;
    const args = ['--permission-mode', mode];
    if (model !== 'default') args.push('--model', model);
    if (Object.keys(settings).length > 0) {
      args.push('--settings', JSON.stringify(settings));
    }
    if (this.sessionId) args.push('--resume', this.sessionId);

    let process;
    try {
      process = new ClaudeProcess({ cwd: this.cwd, args });
    } catch (error) {
      this.setState({ status: 'failed', error: error.message, code: error.code });
      return;
    }
    this.process = process;
    process.onMessage(message => this.handleMessage(message));
    process.onRequest(request => this.handleRequest(request));
    process.onCancelRequest(id => this.cancelRequest(id));
    process.onExit(reason => this.processDidExit(reason));

    try {
      const { models, commands, account } = await process.request({
        subtype: 'initialize'
      });
      if (this.process !== process) return;
      this.setState({
        status: this.state.status === 'starting' ? 'ready' : this.state.status,
        models: models || [],
        commands: commands || [],
        account: account || null
      });
    } catch (error) {
      // The exit of the process says why.
    }
  }

  stopProcess() {
    if (!this.process) return;
    this.process.kill();
    this.process = null;
    this.finishTurn();
  }

  // Start Claude Code again to make it read its configuration.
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

    this.interrupted = false;
    this.repliedInTurn = false;
    this.setState({ status: 'working', activity: null });
    this.process.send({
      type: 'user',
      session_id: '',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'text', text }] }
    });
  }

  async interrupt() {
    if (this.state.status !== 'working' || !this.process) return;
    this.interrupted = true;
    this.setState({ activity: 'Stopping' });
    for (const item of this.items) {
      if (item.type === 'request' && !item.answer) {
        this.answer(item, { answer: 'Stopped', message: 'The user stopped you.' });
      }
    }
    await this.control({ subtype: 'interrupt' });
  }

  async setModel(model) {
    this.setState({ model });
    await this.control({
      subtype: 'set_model',
      model: model === 'default' ? undefined : model
    });
  }

  async setMode(mode) {
    this.setState({ mode });
    await this.control({ subtype: 'set_permission_mode', mode });
  }

  // `null` is the default of the model.
  async setEffort(effort) {
    this.setState({ effort });
    await this.control({
      subtype: 'apply_flag_settings',
      settings: { effortLevel: effort }
    });
  }

  // How many tokens fit into the context before it is summarized. `null` is the
  // default of the model.
  async setCompactAt(compactAt) {
    this.setState({ compactAt });
    await this.control({
      subtype: 'apply_flag_settings',
      settings: { autoCompactWindow: compactAt }
    });
  }

  // Returns a {Promise} for what the context consists of.
  getContextUsage() {
    return this.process.request({ subtype: 'get_context_usage' });
  }

  async getMcpServers() {
    const { mcpServers } = await this.process.request({ subtype: 'mcp_status' });
    return mcpServers || [];
  }

  setMcpServerEnabled(serverName, enabled) {
    return this.process.request({ subtype: 'mcp_toggle', serverName, enabled });
  }

  reconnectMcpServer(serverName) {
    return this.process.request({ subtype: 'mcp_reconnect', serverName });
  }

  // Add a server to the configuration of Claude Code. `target` is a URL or a
  // command, and `scope` is `user`, `local` or `project`.
  async addMcpServer({ name, target, scope }) {
    const args = ['mcp', 'add', '--scope', scope];
    if (/^https?:\/\//.test(target)) {
      const transport = /\/sse\/?$/.test(target) ? 'sse' : 'http';
      args.push('--transport', transport, name, target);
    } else {
      args.push(name, '--', ...splitCommand(target));
    }
    await ClaudeProcess.run(args, { cwd: this.cwd });
    await this.restart();
  }

  async removeMcpServer({ name, scope }) {
    const args = ['mcp', 'remove', name];
    if (['user', 'local', 'project'].includes(scope)) {
      args.push('--scope', scope);
    }
    await ClaudeProcess.run(args, { cwd: this.cwd });
    await this.restart();
  }

  // Send a control request whose only effect is on Claude Code.
  async control(request) {
    if (!this.process) return;
    try {
      await this.process.request(request);
    } catch (error) {
      if (this.process) this.addNotice('error', error.message);
    }
  }

  // Answer an item of the type `request`.
  //
  // * `answer` A {String} to remember what was answered.
  // * `allow` (optional) Whether Claude may go ahead.
  // * `input` (optional) A replacement for the input of the tool.
  // * `permissions` (optional) Changes to what is allowed from now on.
  // * `message` (optional) What to tell Claude if it may not go ahead.
  answer(item, { answer, allow = false, input, permissions, message }) {
    if (item.answer || !this.process) return;
    this.updateItem(item, { answer });
    this.setState({ activity: null });
    this.process.respond(
      item.requestId,
      allow
        ? {
            behavior: 'allow',
            updatedInput: input || item.input,
            updatedPermissions: permissions
          }
        : {
            behavior: 'deny',
            message: message || 'The user did not allow this.'
          }
    );
  }

  /*
  Section: What Claude Code says
  */

  handleRequest(request) {
    if (request.subtype === 'can_use_tool') {
      const kinds = { AskUserQuestion: 'question', ExitPlanMode: 'plan' };
      this.addItem({
        type: 'request',
        kind: kinds[request.tool_name] || 'permission',
        requestId: request.id,
        toolName: request.tool_name,
        toolId: request.tool_use_id,
        input: request.input,
        reason: request.decision_reason,
        suggestions: request.permission_suggestions || []
      });
      this.setState({ activity: 'Waiting for you' });
    } else if (request.subtype === 'elicitation') {
      this.process.respond(request.id, { action: 'decline' });
      this.addNotice(
        'warning',
        `The MCP server ${request.mcp_server_name} asked for input, which the chat can't show: ${request.message}`
      );
    } else {
      this.process.respondWithError(request.id, 'This is not supported.');
    }
  }

  cancelRequest(id) {
    const item = this.items.find(
      ({ requestId, answer }) => requestId === id && !answer
    );
    if (item) this.updateItem(item, { answer: 'No longer needed' });
  }

  handleMessage(message) {
    if (message.session_id) this.sessionId = message.session_id;
    // What agents do that were started by this one is only shown as the progress
    // of the tool that started them.
    if (message.parent_tool_use_id) {
      this.handleSubagent(message);
      return;
    }

    switch (message.type) {
      case 'system':
        this.handleSystemMessage(message);
        break;
      case 'stream_event':
        this.handleStreamEvent(message.event);
        break;
      case 'assistant':
        this.handleAssistantMessage(message);
        break;
      case 'user':
        this.handleUserMessage(message);
        break;
      case 'result':
        this.handleResult(message);
        break;
      case 'rate_limit_event':
        this.handleRateLimit(message.rate_limit_info);
        break;
    }
  }

  handleSystemMessage(message) {
    switch (message.subtype) {
      case 'init':
        this.setState({
          currentModel: message.model,
          mode: message.permissionMode || this.state.mode
        });
        break;
      case 'status':
        if (message.permissionMode) {
          this.setState({ mode: message.permissionMode });
        }
        if (this.state.status === 'working') {
          this.setState({
            activity: message.status === 'compacting' ? 'Summarizing' : null
          });
        }
        if (message.compact_result === 'failed') {
          this.addNotice(
            'error',
            message.compact_error || 'The conversation could not be summarized.'
          );
        }
        break;
      case 'compact_boundary': {
        const { pre_tokens: before, post_tokens: after } =
          message.compact_metadata || {};
        this.addNotice(
          'info',
          'The conversation so far was summarized to free up context' +
            (before && after
              ? ` (${formatTokens(before)} → ${formatTokens(after)} tokens).`
              : '.')
        );
        if (after && this.state.context) {
          this.setState({ context: { ...this.state.context, used: after } });
        }
        break;
      }
      case 'api_retry':
        this.setState({
          activity: `Trying again (${message.attempt} of ${message.max_retries})`
        });
        break;
      case 'local_command_output':
        this.addReply(message.content);
        break;
      case 'permission_denied': {
        const item = this.tools.get(message.tool_use_id);
        if (item) {
          this.updateItem(item, {
            status: 'failed',
            output: message.decision_reason || message.message
          });
        }
        break;
      }
    }
  }

  handleStreamEvent(event) {
    switch (event.type) {
      case 'message_start':
        this.messageId = event.message.id;
        this.streams.clear();
        this.countContext(event.message.usage);
        if (this.state.activity !== null) this.setState({ activity: null });
        break;
      case 'content_block_start': {
        const block = event.content_block;
        if (block.type === 'tool_use') {
          const item = this.addTool(block, 'writing');
          this.streams.set(event.index, { item, json: '' });
        } else if (block.type === 'text' || block.type === 'thinking') {
          this.streams.set(event.index, {
            type: block.type,
            text: block.text || block.thinking || ''
          });
        }
        break;
      }
      case 'content_block_delta': {
        const stream = this.streams.get(event.index);
        if (stream) this.handleDelta(stream, event.delta);
        break;
      }
      case 'content_block_stop': {
        const stream = this.streams.get(event.index);
        if (stream && stream.item && stream.type) {
          this.updateItem(stream.item, { streaming: false });
        }
        break;
      }
      case 'message_delta':
        this.countReply(event.usage);
        break;
    }
  }

  handleDelta(stream, delta) {
    if (delta.type === 'input_json_delta') {
      stream.json += delta.partial_json;
      this.updateItem(stream.item, {
        input: parsePartialStrings(stream.json)
      });
    } else if (delta.type === 'text_delta' || delta.type === 'thinking_delta') {
      stream.text += delta.text || delta.thinking || '';
      if (!stream.item) {
        // Don't show anything for a message that begins with white space.
        if (!stream.text.trim()) return;
        this.repliedInTurn = true;
        stream.item = this.addItem({
          type: stream.type,
          messageId: this.messageId,
          text: stream.text,
          streaming: true
        });
      } else {
        this.updateItem(stream.item, { text: stream.text });
      }
    }
  }

  // This repeats what was streamed, so only add what wasn't.
  handleAssistantMessage({ message, error }) {
    if (error === 'authentication_failed' || error === 'oauth_org_not_allowed') {
      this.addNotice('login', 'Claude Code is not signed in.');
      this.repliedInTurn = true;
      return;
    }

    for (const block of message.content) {
      if (block.type === 'tool_use') {
        const item = this.tools.get(block.id) || this.addTool(block, 'running');
        this.updateItem(item, { input: block.input, status: 'running' });
      } else if (block.type === 'text' || block.type === 'thinking') {
        const text = block.text || block.thinking || '';
        const wasStreamed = this.items.some(
          item => item.messageId === message.id && item.type === block.type
        );
        if (text.trim() && !wasStreamed) {
          this.repliedInTurn = true;
          this.addItem({ type: block.type, messageId: message.id, text });
        }
      }
    }
  }

  handleUserMessage({ message, tool_use_result: result }) {
    if (typeof message.content === 'string') {
      const [, output] =
        message.content.match(
          /<local-command-std(?:out|err)>([^]*?)<\/local-command-std/
        ) || [];
      if (output) this.addReply(output);
      return;
    }
    for (const block of message.content) {
      if (block.type !== 'tool_result') continue;
      const item = this.tools.get(block.tool_use_id);
      if (!item) continue;

      const failed = Boolean(block.is_error);
      this.updateItem(item, {
        status: failed ? 'failed' : 'done',
        output: getText(block.content).slice(0, 20000),
        patch: (result && result.structuredPatch) || undefined,
        isNew: Boolean(result && result.type === 'create')
      });
      if (!failed && EDIT_TOOLS.has(item.name)) {
        const { file_path: file, notebook_path: notebook } = item.input;
        this.emitter.emit('did-edit-file', { path: file || notebook, item });
      }
    }
  }

  handleSubagent({ type, message, parent_tool_use_id: id }) {
    const item = this.tools.get(id);
    if (!item || type !== 'assistant') return;
    const steps = message.content.filter(({ type }) => type === 'tool_use');
    if (steps.length > 0) {
      this.updateItem(item, { steps: (item.steps || 0) + steps.length });
    }
  }

  handleResult(message) {
    const model = Object.entries(message.modelUsage || {}).find(
      ([name]) => name === this.state.currentModel
    );
    const [usage] = [
      ...(model ? [model[1]] : []),
      ...Object.values(message.modelUsage || {})
    ];
    if (usage && usage.contextWindow) {
      this.setState({
        context: { used: 0, ...this.state.context, size: usage.contextWindow }
      });
    }

    if (this.interrupted) {
      this.addNotice('info', 'Stopped.');
    } else if (message.is_error || message.subtype !== 'success') {
      if (!this.repliedInTurn) {
        const errors = message.errors || [message.result];
        this.addNotice(
          'error',
          errors.filter(Boolean).join('\n') || 'Something went wrong.'
        );
      }
    } else if (!this.repliedInTurn && message.result) {
      this.addReply(message.result);
    }

    this.interrupted = false;
    this.repliedInTurn = false;
    this.finishTurn();
    this.setState({ status: 'ready', activity: null });
  }

  handleRateLimit(info) {
    if (!info || info.status === this.rateLimitStatus) return;
    this.rateLimitStatus = info.status;
    if (info.status === 'allowed') return;

    const limit = {
      five_hour: '5-hour limit',
      seven_day: 'weekly limit',
      seven_day_opus: 'weekly Opus limit',
      seven_day_sonnet: 'weekly Sonnet limit'
    }[info.rateLimitType];
    const reset = info.resetsAt
      ? ` It resets ${new Date(info.resetsAt * 1000).toLocaleString([], {
          weekday: 'short',
          hour: 'numeric',
          minute: '2-digit'
        })}.`
      : '';
    this.addNotice(
      'warning',
      (info.status === 'rejected'
        ? `You have reached your ${limit || 'usage limit'}.`
        : `You are close to your ${limit || 'usage limit'}.`) + reset
    );
  }

  /*
  Section: Items and state
  */

  // Nothing is in progress anymore.
  finishTurn() {
    this.streams.clear();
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

  // What was sent to the model and what it answers is what is in the context.
  countContext(usage) {
    if (!usage) return;
    this.contextSent =
      (usage.input_tokens || 0) +
      (usage.cache_read_input_tokens || 0) +
      (usage.cache_creation_input_tokens || 0);
    this.countReply(usage);
  }

  countReply(usage) {
    if (!usage || !this.contextSent) return;
    const used = this.contextSent + (usage.output_tokens || 0);
    this.setState({ context: { size: null, ...this.state.context, used } });
  }

  addTool({ id, name, input }, status) {
    this.repliedInTurn = true;
    const item = this.addItem({
      type: 'tool',
      name,
      input: input || {},
      status
    });
    this.tools.set(id, item);
    return item;
  }

  addReply(text) {
    this.repliedInTurn = true;
    this.addItem({ type: 'text', text });
  }

  addNotice(level, text) {
    this.addItem({ type: 'notice', level, text });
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
};

function getText(content) {
  if (typeof content === 'string') return content;
  return (content || [])
    .map(block => (block.type === 'text' ? block.text : `[${block.type}]`))
    .join('\n');
}

function formatTokens(count) {
  return count < 1000 ? String(count) : `${Math.round(count / 1000)}k`;
}

// Split a command into words, the way a shell does for plain words and quotes.
function splitCommand(command) {
  const words = command.match(/(?:[^\s"']|"[^"]*"|'[^']*')+/g) || [];
  return words.map(word =>
    word.replace(/"([^"]*)"|'([^']*)'/g, (_, double, single) =>
      double === undefined ? single : double
    )
  );
}

module.exports.formatTokens = formatTokens;
module.exports.EDIT_TOOLS = EDIT_TOOLS;
