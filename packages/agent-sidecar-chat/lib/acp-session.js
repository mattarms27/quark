const { structuredPatch } = require('diff');
const { getContent, getQuestions } = require('./form-schema');
const Session = require('./session');

const AUTHENTICATION_REQUIRED = -32000;

// The names that the views use for each kind of tool.
const TOOL_NAMES = {
  delete: 'Delete',
  edit: 'Edit',
  execute: 'Bash',
  fetch: 'WebFetch',
  move: 'Move',
  read: 'Read',
  search: 'Grep',
};

// A conversation with an agent that speaks the Agent Client Protocol.
//
// Subclasses implement `launch` and can say more about their tools.
module.exports = class AcpSession extends Session {
  constructor(options) {
    super(options);
    this.queue = [];
    this.options = {};
  }

  async initialize(process) {
    await process.request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'quark', title: 'Quark', version: '1.0.0' },
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        elicitation: { form: {} },
        session: { compaction: {} },
      },
    });

    const parameters = { cwd: this.cwd, mcpServers: [] };
    let response = null;
    if (this.sessionId) {
      try {
        response = await process.request('session/resume', {
          ...parameters,
          sessionId: this.sessionId,
        });
      } catch (error) {
        if (this.process !== process) return;
        this.addNotice(
          'warning',
          `${this.constructor.label} has forgotten this conversation, so it starts over.`,
        );
      }
    }
    if (!response) {
      response = await process.request('session/new', parameters);
      this.sessionId = response.sessionId;
    }

    const { model, effort } = this.state;
    this.updateOptions(response.configOptions || []);
    // Go on with what was chosen the last time, if that still exists.
    if (model && model !== this.state.model) await this.setModel(model, true);
    if (effort && effort !== this.state.effort) {
      await this.setEffort(effort, true);
    }
  }

  initializationDidFail(error) {
    super.initializationDidFail(error);
    if (error.code === AUTHENTICATION_REQUIRED) this.addSignInNotice();
  }

  // The agent decides what can be chosen, which can depend on other choices.
  updateOptions(configOptions) {
    const find = (category) => {
      const option = configOptions.find(
        (option) => option.category === category,
      );
      if (!option) return { currentValue: null, options: [] };
      const options = option.options.flatMap(
        (entry) => entry.options || [entry],
      );
      return { ...option, options };
    };
    this.options = {
      model: find('model'),
      mode: find('mode'),
      effort: find('thought_level'),
    };
    const { model, mode, effort } = this.options;
    this.setState({
      models: model.options.map((option) => this.describeModel(option)),
      model: model.currentValue,
      modes: mode.options.map(({ value, name, description }) => ({
        value,
        label: name,
        description,
      })),
      mode: mode.currentValue,
      efforts: effort.options.map(({ value }) => value),
      effort: effort.currentValue,
    });
  }

  describeModel({ value, name, description }) {
    return { value, displayName: name, description };
  }

  /*
  Section: What the user can do
  */

  // Only one message can be answered at a time, so the others have to wait.
  async prompt(text) {
    this.queue.push(text);
    if (this.isPrompting) return;

    const { process } = this;
    this.isPrompting = true;
    try {
      await this.ready;
      while (this.queue.length > 0 && this.process === process) {
        this.interrupted = false;
        this.planItem = null;
        const { stopReason } = await process.request('session/prompt', {
          sessionId: this.sessionId,
          prompt: [{ type: 'text', text: this.queue.shift() }],
        });
        this.finishTurn();
        this.handleStop(stopReason);
      }
    } catch (error) {
      if (this.process === process) {
        if (error.code === AUTHENTICATION_REQUIRED) {
          this.addSignInNotice();
        } else {
          this.addNotice('error', error.message);
        }
      }
    } finally {
      this.isPrompting = false;
      if (this.process === process) {
        this.finishTurn();
        this.setState({ status: 'ready', activity: null });
      }
    }
  }

  handleStop(reason) {
    if (this.interrupted) {
      this.addNotice('info', 'Stopped.');
    } else if (reason === 'cancelled') {
      this.addNotice(
        'info',
        `${this.constructor.label} stopped, because that was not allowed.`,
      );
    } else if (reason !== 'end_turn') {
      const reasons = {
        max_tokens: 'The answer got too long.',
        max_turn_requests: 'It took too many steps.',
        refusal: `${this.constructor.label} declined to answer this.`,
      };
      this.addNotice('warning', reasons[reason] || `It stopped: ${reason}.`);
    }
  }

  cancelTurn() {
    this.queue = [];
    this.process.notify('session/cancel', { sessionId: this.sessionId });
  }

  compact() {
    return this.send('/compact');
  }

  setModel(model, quietly) {
    return this.setOption('model', model, quietly);
  }

  setMode(mode) {
    return this.setOption('mode', mode);
  }

  setEffort(effort, quietly) {
    return this.setOption('effort', effort, quietly);
  }

  async setOption(name, value, quietly) {
    const { id, options } = this.options[name];
    if (!options.some((option) => option.value === value)) return;
    const { process } = this;
    const set = async () => {
      const { configOptions } = await process.request(
        'session/set_config_option',
        { sessionId: this.sessionId, configId: id, value },
      );
      if (configOptions && this.process === process) {
        this.updateOptions(configOptions);
      }
    };
    if (quietly) {
      await set().catch(() => {});
    } else {
      await this.control(set);
    }
  }

  async getContextUsage() {
    const { used, size } = this.state.context || {};
    if (!size) return null;
    return {
      totalTokens: used,
      maxTokens: size,
      percentage: (used / size) * 100,
    };
  }

  respond(item, { allow, always, answers, stopped }) {
    if (item.kind === 'question') {
      this.process.respond(
        item.requestId,
        answers
          ? { action: 'accept', content: getContent(item.questions, answers) }
          : { action: 'cancel' },
      );
      return;
    }

    const kinds = allow
      ? [always ? 'allow_always' : 'allow_once', 'allow_once', 'allow_always']
      : ['reject_once', 'reject_always'];
    const option = kinds
      .map((kind) => item.options.find((option) => option.kind === kind))
      .find(Boolean);
    this.process.respond(item.requestId, {
      outcome:
        stopped || !option
          ? { outcome: 'cancelled' }
          : { outcome: 'selected', optionId: option.optionId },
    });
  }

  /*
  Section: What the agent says
  */

  handleRequest({ id, method, params }) {
    if (method === 'session/request_permission') {
      const { toolCall, options } = params;
      const item = this.tools.get(toolCall.toolCallId);
      const { name, input } = this.describeTool(toolCall);
      this.addItem({
        type: 'request',
        kind: 'permission',
        requestId: id,
        toolName: item ? item.name : name,
        input: { ...(item && item.input), ...input },
        options,
        always: options.some(({ kind }) => kind === 'allow_always')
          ? 'Always allow'
          : null,
      });
    } else if (method === 'elicitation/create' && params.mode === 'form') {
      this.addItem({
        type: 'request',
        kind: 'question',
        requestId: id,
        input: {},
        questions: getQuestions(params.requestedSchema),
      });
    } else {
      this.process.respondWithError(id, 'This is not supported.');
      return;
    }
    this.setState({ activity: 'Waiting for you' });
  }

  handleMessage({ method, params }) {
    if (method !== 'session/update') return;
    if (this.sessionId && params.sessionId !== this.sessionId) return;
    const { update } = params;

    const child = this.getChildSession(update);
    if (child) {
      if (update.sessionUpdate === 'tool_call') this.countStep(child);
      return;
    }

    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        this.addText('text', update);
        break;
      case 'agent_thought_chunk':
        this.addText('thinking', update);
        break;
      case 'tool_call':
      case 'tool_call_update':
        this.updateTool(update);
        break;
      case 'plan':
        this.updatePlan(update.entries);
        break;
      case 'usage_update':
        this.setState({
          context: { used: update.used, size: update.size },
          cost: update.cost || null,
        });
        break;
      case 'available_commands_update':
        this.setState({
          commands: update.availableCommands.map(
            ({ name, description, input }) => ({
              name,
              description,
              argumentHint: (input && input.hint) || '',
            }),
          ),
        });
        break;
      case 'config_option_update':
        this.updateOptions(update.configOptions);
        break;
      case 'current_mode_update':
        this.setState({ mode: update.currentModeId });
        break;
      case 'compaction_update':
        this.updateCompaction(update);
        break;
    }
  }

  // Which session that was started by this one an update belongs to, if any.
  getChildSession() {
    return null;
  }

  // Show what other agents do as the progress of the tool that started them.
  countStep({ title }) {
    const running = [...this.tools.values()].filter(
      ({ name, status }) => name === 'Agent' && status === 'running',
    );
    const item =
      running.find(({ input }) => input.description === title) || running.pop();
    if (item) this.updateItem(item, { steps: (item.steps || 0) + 1 });
  }

  addText(type, { content, messageId }) {
    if (content.type !== 'text') return;
    const last = this.items[this.items.length - 1];
    if (
      last &&
      last.streaming &&
      last.type === type &&
      last.messageId === messageId
    ) {
      this.updateItem(last, { text: last.text + content.text });
      return;
    }
    // Don't show anything for a message that begins with white space.
    if (!content.text.trim()) return;
    this.finishText();
    this.addItem({ type, messageId, text: content.text, streaming: true });
    if (this.state.activity) this.setState({ activity: null });
  }

  finishText() {
    const last = this.items[this.items.length - 1];
    if (last && last.streaming) this.updateItem(last, { streaming: false });
  }

  updateTool(update) {
    const { name, input } = this.describeTool(update);
    let item = this.tools.get(update.toolCallId);
    if (!item) {
      this.finishText();
      item = this.addTool({ id: update.toolCallId, name, input }, 'writing');
      item.locations = update.locations;
    }

    const changes = {};
    if (update.rawInput) changes.input = { ...item.input, ...input };
    const status = {
      in_progress: 'running',
      completed: 'done',
      failed: 'failed',
    }[update.status];
    if (status) changes.status = status;

    const content = update.content || [];
    const output = content
      .filter(
        ({ type, content }) => type === 'content' && content.type === 'text',
      )
      .map(({ content }) => content.text)
      .join('\n');
    if (output) changes.output = output.slice(0, 20000);
    const diffs = content.filter(({ type }) => type === 'diff');
    if (diffs.length > 0) {
      changes.patch = diffs.flatMap(({ path, oldText, newText }) => {
        const { hunks } = structuredPatch(
          path,
          path,
          oldText || '',
          newText,
          '',
          '',
          {
            context: 3,
          },
        );
        return hunks.map((hunk, index) => ({
          title: diffs.length > 1 && index === 0 ? path : undefined,
          lines: hunk.lines.filter((line) => line[0] !== '\\'),
        }));
      });
    }
    if (status === 'done' && item.name === 'Write') {
      changes.isNew = diffs.length === 0 || diffs[0].oldText == null;
    }
    this.updateItem(item, changes);

    if (status === 'done' && (update.kind || item.kind) !== 'read') {
      const paths = diffs.map(({ path }) => path);
      if (paths.length === 0 && Session.EDIT_TOOLS.has(item.name)) {
        paths.push(...(update.locations || []).map(({ path }) => path));
      }
      for (const path of new Set(paths)) this.didEditFile(path, item);
    }
  }

  // Get the name and input that the views expect from what the agent calls them.
  describeTool({ kind, title, rawInput, locations }) {
    const [location] = locations || [];
    const input = { ...rawInput };
    if (location && /^(read|edit|delete|move)$/.test(kind)) {
      input.file_path = location.path;
    }
    return { name: TOOL_NAMES[kind] || title || 'Tool', input };
  }

  updatePlan(entries) {
    const input = {
      todos: entries.map(({ content, status }) => ({ content, status })),
    };
    if (this.planItem) {
      this.updateItem(this.planItem, { input });
    } else {
      this.finishText();
      this.planItem = this.addItem({
        type: 'tool',
        name: 'TodoWrite',
        input,
        status: 'done',
      });
    }
  }

  updateCompaction({ status }) {
    if (status === 'in_progress') {
      this.setState({ activity: 'Summarizing' });
    } else if (status === 'completed') {
      this.setState({ activity: null });
      this.addNotice(
        'info',
        'The conversation so far was summarized to free up context.',
      );
    } else if (status === 'failed') {
      this.setState({ activity: null });
      this.addNotice('error', 'The conversation could not be summarized.');
    }
  }
};
