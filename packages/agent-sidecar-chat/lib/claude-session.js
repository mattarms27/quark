const ClaudeProcess = require('./claude-process');
const { findCommand } = require('./environment');
const JsonProcess = require('./json-process');
const parsePartialStrings = require('./partial-json');
const Session = require('./session');

const { EDIT_TOOLS, formatTokens, splitCommand } = Session;

const MODES = [
  {
    value: 'default',
    label: 'Ask before edits',
    description: 'Ask before changing files and running commands',
  },
  {
    value: 'acceptEdits',
    label: 'Edit freely',
    description: 'Change files without asking, but ask before other commands',
  },
  {
    value: 'plan',
    label: 'Plan',
    description: 'Look around and make a plan without changing anything',
  },
  {
    value: 'auto',
    label: 'Auto',
    description: 'Only ask about what looks risky',
  },
];

// A conversation with Claude Code.
module.exports = class ClaudeSession extends Session {
  static id = 'claude';
  static label = 'Claude';
  static installHint = 'Get it at claude.com/claude-code.';
  static signInCommand = 'claude';
  static trustNotice =
    'Claude Code can read, change and run files here. It also uses the settings, hooks and MCP servers that the folder contains, so only go on if you trust where it came from.';

  static getCommand() {
    return findCommand({
      name: 'claude',
      configured: atom.config.get('agent-sidecar-chat.claudePath'),
      directories: ['~/.claude/local'],
    });
  }

  static async listModels({ cwd }) {
    const process = new ClaudeProcess({
      command: this.getCommand(),
      args: [],
      cwd,
    });
    try {
      const { models } = await process.request({ subtype: 'initialize' });
      return models || [];
    } finally {
      process.kill();
    }
  }

  constructor(options) {
    super(options);
    this.streams = new Map();
    this.setState({
      model: this.state.model || 'default',
      mode: 'default',
      features: {
        compactAt: true,
        defaultEffort: true,
        mcpScopes: [
          ['local', 'Only me, in this project'],
          ['user', 'Only me, everywhere'],
          ['project', 'Everyone in this project'],
        ],
      },
    });
    this.updateChoices();
  }

  launch() {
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
    return new ClaudeProcess({
      command: ClaudeSession.getCommand(),
      args,
      cwd: this.cwd,
    });
  }

  async initialize(process) {
    const { models, commands, account } = await process.request({
      subtype: 'initialize',
    });
    this.setState({
      models: models || [],
      commands: commands || [],
      account: account ? describeAccount(account) : null,
    });
    this.updateChoices();
  }

  // The efforts and modes to choose from depend on the model.
  updateChoices() {
    const { models, model, mode } = this.state;
    const { supportedEffortLevels = [], supportsAutoMode } =
      models.find(({ value }) => value === model) || {};
    this.setState({
      // The highest level can't be stored in the settings of Claude Code.
      efforts: supportedEffortLevels.filter((level) => level !== 'max'),
      modes: MODES.filter(
        ({ value }) => value !== 'auto' || supportsAutoMode || mode === 'auto',
      ),
    });
  }

  finishTurn() {
    this.streams.clear();
    super.finishTurn();
  }

  /*
  Section: What the user can do
  */

  prompt(text) {
    this.interrupted = false;
    this.repliedInTurn = false;
    this.process.send({
      type: 'user',
      session_id: '',
      parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'text', text }] },
    });
  }

  compact() {
    return this.send('/compact');
  }

  cancelTurn() {
    return this.request({ subtype: 'interrupt' });
  }

  async setModel(model) {
    this.setState({ model });
    this.updateChoices();
    await this.request({
      subtype: 'set_model',
      model: model === 'default' ? undefined : model,
    });
  }

  async setMode(mode) {
    this.setState({ mode });
    await this.request({ subtype: 'set_permission_mode', mode });
  }

  // `null` is the default of the model.
  async setEffort(effort) {
    this.setState({ effort });
    await this.request({
      subtype: 'apply_flag_settings',
      settings: { effortLevel: effort },
    });
  }

  // How many tokens fit into the context before it is summarized. `null` is the
  // default of the model.
  async setCompactAt(compactAt) {
    this.setState({ compactAt });
    await this.request({
      subtype: 'apply_flag_settings',
      settings: { autoCompactWindow: compactAt },
    });
  }

  // Returns a {Promise} for what the context consists of.
  getContextUsage() {
    return this.process.request({ subtype: 'get_context_usage' });
  }

  async getMcpServers() {
    const { mcpServers } = await this.process.request({
      subtype: 'mcp_status',
    });
    return (mcpServers || []).map((server) => ({
      ...server,
      canToggle: true,
      canReconnect: true,
      canRemove: ['user', 'local', 'project'].includes(server.scope),
      signInHint: 'Run claude in the terminal and use /mcp there to sign in.',
    }));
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
    await this.runCommand(args);
    await this.restart();
  }

  async removeMcpServer({ name, scope }) {
    const args = ['mcp', 'remove', name];
    if (['user', 'local', 'project'].includes(scope)) {
      args.push('--scope', scope);
    }
    await this.runCommand(args);
    await this.restart();
  }

  runCommand(args) {
    return JsonProcess.run({
      name: 'Claude Code',
      command: ClaudeSession.getCommand(),
      args,
      cwd: this.cwd,
    });
  }

  // Send a control request whose only effect is on Claude Code.
  request(request) {
    return this.control(() => this.process.request(request));
  }

  respond(item, { allow, always, mode, answers, message }) {
    if (!allow) {
      this.process.respond(item.requestId, {
        behavior: 'deny',
        message: message || 'The user did not allow this.',
      });
      return;
    }

    const response = { behavior: 'allow', updatedInput: item.input };
    if (always) response.updatedPermissions = item.suggestions;
    if (mode) {
      response.updatedPermissions = [
        { type: 'setMode', mode, destination: 'session' },
      ];
    }
    if (answers) {
      response.updatedInput = {
        ...item.input,
        answers: Object.fromEntries(
          item.questions.map(({ question }, index) => {
            const { selected, other } = answers[index];
            return [question, [...selected, other].filter(Boolean).join(', ')];
          }),
        ),
      };
    }
    this.process.respond(item.requestId, response);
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
        questions: request.input.questions,
        suggestions: request.permission_suggestions || [],
        always: describeSuggestions(request.permission_suggestions || []),
      });
      this.setState({ activity: 'Waiting for you' });
    } else if (request.subtype === 'elicitation') {
      this.process.respond(request.id, { action: 'decline' });
      this.addNotice(
        'warning',
        `The MCP server ${request.mcp_server_name} asked for input, which the chat can't show: ${request.message}`,
      );
    } else {
      this.process.respondWithError(request.id, 'This is not supported.');
    }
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
          mode: message.permissionMode || this.state.mode,
        });
        break;
      case 'status':
        if (message.permissionMode) {
          this.setState({ mode: message.permissionMode });
        }
        if (this.state.status === 'working') {
          this.setState({
            activity: message.status === 'compacting' ? 'Summarizing' : null,
          });
        }
        if (message.compact_result === 'failed') {
          this.addNotice(
            'error',
            message.compact_error ||
              'The conversation could not be summarized.',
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
              : '.'),
        );
        if (after && this.state.context) {
          this.setState({ context: { ...this.state.context, used: after } });
        }
        break;
      }
      case 'api_retry':
        this.setState({
          activity: `Trying again (${message.attempt} of ${message.max_retries})`,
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
            output: message.decision_reason || message.message,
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
            text: block.text || block.thinking || '',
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
        input: parsePartialStrings(stream.json),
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
          streaming: true,
        });
      } else {
        this.updateItem(stream.item, { text: stream.text });
      }
    }
  }

  // This repeats what was streamed, so only add what wasn't.
  handleAssistantMessage({ message, error }) {
    if (
      error === 'authentication_failed' ||
      error === 'oauth_org_not_allowed'
    ) {
      this.addSignInNotice();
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
          (item) => item.messageId === message.id && item.type === block.type,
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
          /<local-command-std(?:out|err)>([^]*?)<\/local-command-std/,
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
        isNew: Boolean(result && result.type === 'create'),
      });
      if (!failed && EDIT_TOOLS.has(item.name)) {
        const { file_path: file, notebook_path: notebook } = item.input;
        this.didEditFile(file || notebook, item);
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
      ([name]) => name === this.state.currentModel,
    );
    const [usage] = [
      ...(model ? [model[1]] : []),
      ...Object.values(message.modelUsage || {}),
    ];
    if (usage && usage.contextWindow) {
      this.setState({
        context: { used: 0, ...this.state.context, size: usage.contextWindow },
      });
    }

    if (this.interrupted) {
      this.addNotice('info', 'Stopped.');
    } else if (message.is_error || message.subtype !== 'success') {
      if (!this.repliedInTurn) {
        const errors = message.errors || [message.result];
        this.addNotice(
          'error',
          errors.filter(Boolean).join('\n') || 'Something went wrong.',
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
      seven_day_sonnet: 'weekly Sonnet limit',
    }[info.rateLimitType];
    const reset = info.resetsAt
      ? ` It resets ${new Date(info.resetsAt * 1000).toLocaleString([], {
          weekday: 'short',
          hour: 'numeric',
          minute: '2-digit',
        })}.`
      : '';
    this.addNotice(
      'warning',
      (info.status === 'rejected'
        ? `You have reached your ${limit || 'usage limit'}.`
        : `You are close to your ${limit || 'usage limit'}.`) + reset,
    );
  }

  /*
  Section: Items and state
  */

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

  addTool(tool, status) {
    this.repliedInTurn = true;
    return super.addTool(tool, status);
  }

  addReply(text) {
    this.repliedInTurn = true;
    this.addItem({ type: 'text', text });
  }
};

function getText(content) {
  if (typeof content === 'string') return content;
  return (content || [])
    .map((block) => (block.type === 'text' ? block.text : `[${block.type}]`))
    .join('\n');
}

function describeAccount({
  email,
  organization,
  subscriptionType,
  apiKeySource,
}) {
  const usesKey = apiKeySource && !/^(none|oauth)$/.test(apiKeySource);
  return (
    [
      email,
      organization,
      usesKey
        ? 'Uses an API key, which is billed separately'
        : subscriptionType && `${subscriptionType} subscription`,
    ]
      .filter(Boolean)
      .join(' · ') || 'Signed in'
  );
}

// What is allowed by allowing something always.
function describeSuggestions(suggestions) {
  if (suggestions.length === 0) return null;
  const mode = suggestions.find(({ type }) => type === 'setMode');
  if (mode && mode.mode === 'acceptEdits') return 'Allow all edits';
  const rules = suggestions
    .flatMap(({ rules }) => rules || [])
    .map(({ toolName, ruleContent }) => ruleContent || toolName);
  if (rules.length === 0) return 'Always allow';
  const text = rules.join(', ');
  return `Always allow ${text.length > 40 ? `${text.slice(0, 40)}…` : text}`;
}
