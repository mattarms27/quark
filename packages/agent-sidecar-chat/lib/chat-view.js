const path = require('path');
const { CompositeDisposable } = require('atom');
const agents = require('./agents');
const ChangeTracker = require('./change-tracker');
const Composer = require('./composer');
const ContextPanel = require('./context-panel');
const h = require('./dom');
const buildItemView = require('./item-views');
const { getVisiblePaths, glow } = require('./file-glow');
const LiveEdits = require('./live-edits');
const buildSpinner = require('./spinner');
const preferences = require('./preferences');
const { formatTokens } = require('./session');
const SettingsPanel = require('./settings-panel');

// Commands that the chat handles itself.
const LOCAL_COMMANDS = [
  { name: 'clear', aliases: ['new', 'reset'], description: 'Start a new chat' },
  { name: 'context', description: 'Show what the context consists of' },
  { name: 'mcp', description: 'Manage MCP servers' },
  { name: 'model', description: 'Choose a model' },
  {
    name: 'settings',
    aliases: ['config', 'permissions', 'effort'],
    description: 'Change the settings of the chat',
  },
];

module.exports = class ChatView {
  constructor({ getFolder, getTreeView, state, toggleMenu, confirm }) {
    this.getFolder = getFolder;
    this.getTreeView = getTreeView;
    this.toggleMenu = toggleMenu;
    this.confirm = confirm;
    this.agent = agents.get((state && state.agent) || preferences.get().agent);
    this.liveEdits = new LiveEdits();
    this.changeTracker = new ChangeTracker();
    this.itemViews = new Map();
    this.changedItems = new Set();

    this.log = h('div.agent-chat-log', {
      tabIndex: -1,
      onClick: (event) => this.handleClick(event),
    });
    this.status = h('div.agent-chat-status', { hidden: true });
    this.folderNotice = h('div.agent-chat-folder-notice', { hidden: true });
    this.composer = new Composer({
      getCommands: () => this.getCommands(),
      onSubmit: (text) => this.submit(text),
    });
    this.footer = this.buildFooter();
    this.main = h(
      'div.agent-chat-main',
      null,
      this.log,
      this.folderNotice,
      this.status,
      this.composer.element,
      this.footer,
    );
    this.element = h('div.agent-chat', null, this.main);

    this.subscriptions = new CompositeDisposable(
      atom.project.onDidChangePaths((paths) => this.projectDidChange(paths)),
      atom.commands.add(this.element, {
        'agent-sidecar-chat:stop': (event) => {
          if (this.session && this.session.state.status === 'working') {
            this.session.interrupt();
          } else {
            event.abortKeyBinding();
          }
        },
        'agent-sidecar-chat:new-chat': () => this.newChat(),
        'core:copy': (event) => {
          // The text of messages can be selected, unlike that of most panels.
          const selection = window.getSelection().toString();
          if (event.target.closest('atom-text-editor') || !selection) {
            event.abortKeyBinding();
          } else {
            atom.clipboard.write(selection);
          }
        },
      }),
    );

    this.openFolder(state);
  }

  destroy() {
    this.subscriptions.dispose();
    this.closePanel();
    this.closeSession();
    this.composer.destroy();
    this.liveEdits.destroy();
    this.changeTracker.destroy();
  }

  serialize() {
    return this.session && this.session.items.length > 0
      ? this.session.serialize()
      : null;
  }

  focus() {
    if (this.start) {
      this.start.querySelector('button').focus();
    } else {
      this.composer.focus();
    }
  }

  /*
  Section: Sessions
  */

  // Begin in the folder of the project. The agent never works anywhere else, so
  // this waits for a folder if there is none.
  openFolder(state) {
    this.closePanel();
    this.closeSession();
    this.hideStart();
    this.folderNotice.hidden = true;

    this.cwd = this.getFolder();
    const { trustedFolders = [] } = preferences.get();
    if (!this.cwd) {
      this.askForFolder();
    } else if (!trustedFolders.includes(this.cwd)) {
      this.askForTrust();
    } else {
      this.openSession(state && state.cwd === this.cwd ? state : null);
    }
  }

  projectDidChange(paths) {
    if (this.cwd && paths.includes(this.cwd)) {
      this.folderNotice.hidden = true;
      return;
    }

    const hasConversation = this.session && this.session.items.length > 0;
    if (!hasConversation) {
      const hadFocus = this.element.contains(document.activeElement);
      this.openFolder();
      if (hadFocus) this.focus();
      return;
    }

    // The conversation is about the folder that it began in.
    const folder = this.getFolder();
    this.folderNotice.hidden = !folder;
    if (!folder) return;
    this.folderNotice.replaceChildren(
      h(
        'span',
        { title: this.cwd },
        `This chat still works in ${path.basename(this.cwd)}.`,
      ),
      h(
        'button.btn',
        { onClick: () => this.newChat() },
        `New chat in ${path.basename(folder)}`,
      ),
    );
  }

  askForFolder() {
    this.showStart(
      h('div.agent-chat-empty-title', null, 'Which folder are we working in?'),
      h('p', null, 'Open a project folder to start a chat.'),
      h(
        'button.btn.btn-primary',
        { onClick: () => atom.addProjectFolder() },
        'Open a folder',
      ),
    );
  }

  // Show something else until a session can begin.
  showStart(...children) {
    this.start = h('div.agent-chat-start', null, children);
    this.main.hidden = true;
    this.element.append(this.start);
  }

  hideStart() {
    if (this.start) this.start.remove();
    this.start = null;
    this.main.hidden = false;
  }

  // Agents read settings from the folder that they are started in, which can make
  // them run commands.
  askForTrust() {
    this.showStart(
      h('div.agent-chat-empty-title', null, 'Do you trust this folder?'),
      h('div.agent-chat-path', null, this.cwd),
      h('p', null, this.agent.trustNotice),
      h(
        'button.btn.btn-primary',
        {
          onClick: () => {
            const { trustedFolders = [] } = preferences.get();
            preferences.set({ trustedFolders: [...trustedFolders, this.cwd] });
            this.hideStart();
            this.openSession(null);
            this.focus();
          },
        },
        'Trust this folder',
      ),
    );
  }

  openSession(state) {
    const Session = this.agent;
    const isSameAgent = state && (state.agent || 'claude') === Session.id;
    this.session = new Session({
      cwd: this.cwd,
      items: (isSameAgent && state.items) || [],
      sessionId: isSameAgent ? state.sessionId : null,
      settings: agents.getPreferences(Session),
    });
    this.sessionSubscriptions = new CompositeDisposable(
      this.session.onDidChangeItem((item) => {
        this.changeTracker.itemDidChange(item);
        this.itemDidChange(item);
      }),
      this.session.onDidChangeState(() => this.renderState()),
      this.session.onDidEditFile(async ({ path, item }) => {
        this.changeTracker.didEditFile(path, item);
        const updated = await this.liveEdits.refresh(path);
        if (!updated && this.session) {
          this.session.updateItem(item, { unsaved: true });
        }
      }),
    );

    this.itemViews.clear();
    this.empty = h(
      'div.agent-chat-empty',
      null,
      h('div.agent-chat-empty-title', null, 'What are we working on?'),
      h('div.agent-chat-path', { title: this.cwd }, path.basename(this.cwd)),
    );
    this.log.replaceChildren(this.empty);
    for (const item of this.session.items) this.itemDidChange(item);
    this.renderState();
    this.session.start();
  }

  closeSession() {
    if (!this.session) return;
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.changedItems.clear();
    this.sessionSubscriptions.dispose();
    this.liveEdits.stop();
    this.session.destroy();
    this.session = null;
  }

  newChat() {
    this.openFolder();
    this.focus();
  }

  // Use a model, which can belong to another agent. That can't see what was said
  // here, so it begins a new chat.
  chooseModel(agent, model) {
    if (agent === this.agent) {
      this.change('model', model);
      return;
    }

    const change = () => {
      agents.setPreferences(agent, { model });
      preferences.set({ agent: agent.id });
      this.agent = agent;
      this.newChat();
    };
    const hasConversation = this.session.items.length > 0;
    const { warning, label } = agent;
    if (warning) {
      this.confirm({
        ...warning,
        message: hasConversation
          ? `${warning.message} It also can't see this chat, so it starts a new one.`
          : warning.message,
        cancelLabel: 'Never mind',
        onConfirm: change,
      });
    } else if (hasConversation) {
      this.confirm({
        title: `Start a new chat with ${label}?`,
        message: `${label} can't see what was said in this chat, so it starts from scratch.`,
        confirmLabel: 'Start a new chat',
        onConfirm: change,
      });
    } else {
      change();
    }
  }

  submit(text) {
    if (!this.session) return false;
    const [, name, argument] = text.match(/^\/(\S+)\s*([^]*)$/) || [];
    const command = LOCAL_COMMANDS.find(
      (command) =>
        command.name === name || (command.aliases || []).includes(name),
    );
    // The agent takes care of commands with an argument, like `/model opus`.
    if (command && !argument) {
      const actions = {
        clear: () => this.newChat(),
        context: () => this.openContext(),
        mcp: () => this.openSettings(),
        model: () => this.openModelMenu(),
        settings: () => this.openSettings(),
      };
      // The composer is cleared first, because this can move the focus.
      setTimeout(actions[command.name]);
      return true;
    }

    this.closePanel();
    this.stickToEnd = true;
    this.session.send(text);
    return true;
  }

  getCommands() {
    const { commands } = this.session ? this.session.state : { commands: [] };
    const local = LOCAL_COMMANDS.flatMap(({ name, aliases = [] }) => [
      name,
      ...aliases,
    ]);
    return [
      ...LOCAL_COMMANDS,
      ...commands.filter(({ name }) => !local.includes(name)),
    ].sort((a, b) => a.name.localeCompare(b.name));
  }

  /*
  Section: The conversation
  */

  // Items can change many times per frame while they are streamed.
  itemDidChange(item) {
    this.changedItems.add(item);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.renderItems();
    });
  }

  renderItems() {
    const { scrollHeight, scrollTop, clientHeight } = this.log;
    const hadFocus = this.log.contains(document.activeElement);
    const wasAtEnd = scrollHeight - scrollTop - clientHeight < 40;

    for (const item of this.changedItems) {
      const view = this.itemViews.get(item.id);
      if (view) {
        view.update();
      } else {
        const newView = buildItemView(item, this.session);
        this.itemViews.set(item.id, newView);
        this.log.append(newView.element);
      }
    }
    this.changedItems.clear();
    this.empty.hidden = this.itemViews.size > 0;

    if (wasAtEnd || this.stickToEnd) this.log.scrollTop = this.log.scrollHeight;
    this.stickToEnd = false;
    // The button that had it is gone.
    if (hadFocus && document.activeElement === document.body) {
      this.composer.focus();
    }
  }

  handleClick(event) {
    const link = event.target.closest('a[href]');
    if (!link) return;
    const href = link.getAttribute('href');
    if (/^[a-z][a-z+.-]+:/i.test(href) || href.startsWith('#')) return;

    // A link to a file, possibly with the number of a line.
    event.preventDefault();
    event.stopPropagation();
    const [, file, line] = decodeURIComponent(href).match(
      /^(.*?)(?:[:#]L?(\d+).*)?$/,
    );
    atom.workspace.open(path.resolve(this.cwd, file), {
      initialLine: line ? Number(line) - 1 : undefined,
    });
  }

  /*
  Section: The state of the session
  */

  buildFooter() {
    const menuButton = (name, onClick) =>
      h(`button.agent-chat-menu-button.${name}`, {
        'aria-haspopup': 'menu',
        onClick,
      });
    this.modelButton = menuButton('model', () => this.openModelMenu());
    this.modeButton = menuButton('mode', () => this.openModeMenu());
    this.contextButton = h('button.agent-chat-menu-button.context', {
      title: 'Context',
      onClick: () => this.openContext(),
    });
    this.sendButton = h('button.btn.agent-chat-send', {
      onClick: () => {
        if (this.isWorking() && !this.composer.editor.getText().trim()) {
          this.session.interrupt();
        } else {
          this.composer.submit();
        }
      },
    });
    return h(
      'div.agent-chat-footer',
      null,
      this.modelButton,
      this.modeButton,
      h('span.agent-chat-spacer'),
      this.contextButton,
      h('button.agent-chat-icon-button.icon.icon-plus', {
        'aria-label': 'New chat',
        title: 'New chat',
        onClick: () => this.newChat(),
      }),
      h('button.agent-chat-icon-button.icon.icon-gear', {
        'aria-label': 'Settings',
        title: 'Settings',
        onClick: () => this.openSettings(),
      }),
      this.sendButton,
    );
  }

  isWorking() {
    return Boolean(this.session) && this.session.state.status === 'working';
  }

  renderState() {
    const { state } = this.session;
    const isWorking = state.status === 'working';
    if (isWorking) {
      this.liveEdits.start();
      if (!this.wasWorking) this.changeTracker.start(getVisiblePaths());
    } else if (this.wasWorking) {
      this.liveEdits.stop();
      this.showChanges();
    }
    this.wasWorking = isWorking;

    const model = state.models.find(({ value }) => value === state.model);
    const mode = state.modes.find(({ value }) => value === state.mode);
    const { label: agentLabel } = this.agent;
    setMenuLabel(
      this.modelButton,
      model && model.value !== 'default' ? model.displayName : agentLabel,
    );
    setMenuLabel(this.modeButton, mode ? mode.label : 'Mode');
    this.modeButton.hidden = state.modes.length === 0;
    if (state.models.length > 0 && state.models !== this.knownModels) {
      this.knownModels = state.models;
      agents.setModels(this.agent, state.models);
    }

    const { context } = state;
    const share = context && context.size ? context.used / context.size : null;
    this.contextButton.disabled = !this.session.isRunning();
    this.contextButton.textContent = share
      ? `${Math.round(share * 100)}% used`
      : context
        ? `${formatTokens(context.used)} tokens`
        : 'Context';
    this.contextButton.classList.toggle('full', share > 0.8);

    const label = isWorking ? 'Stop' : 'Send';
    this.sendButton.textContent = label;
    this.sendButton.classList.toggle('btn-primary', !isWorking);

    this.renderStatus(state);
  }

  // Point out the files that the agent has changed.
  async showChanges() {
    const changes = await this.changeTracker.finish();
    await glow(this.getTreeView(), changes);
  }

  renderStatus({ status, activity, error, code }) {
    this.status.className = `agent-chat-status ${status}`;
    if (status === 'failed') {
      const hint =
        code === 'ENOENT'
          ? ` ${this.agent.installHint} If it is installed, enter its path in the settings of the agent-sidecar-chat package.`
          : '';
      this.status.replaceChildren(
        h('span', null, error + hint),
        h('button.btn', { onClick: () => this.session.start() }, 'Try again'),
      );
    } else {
      const text = {
        starting: `Starting ${this.agent.label}`,
        working: activity || 'Working',
      }[status];
      // Keep what is there, so that the spinner goes on.
      if (!this.statusText || !this.status.contains(this.statusText)) {
        this.statusText = h('span');
        this.status.replaceChildren(this.statusText, buildSpinner());
      }
      this.statusText.textContent = text || '';
    }
    this.status.hidden = status === 'ready' || status === 'stopped';
  }

  /*
  Section: Menus and panels
  */

  change(name, value) {
    const { session } = this;
    if (name === 'model') session.setModel(value);
    if (name === 'mode') session.setMode(value);
    if (name === 'effort') session.setEffort(value);
    if (name === 'compactAt') session.setCompactAt(value);
    // Being asked is the default of every new chat.
    if (name !== 'mode') agents.setPreferences(this.agent, { [name]: value });
  }

  // The models of every agent, in a submenu for each.
  openModelMenu() {
    this.toggleMenu({
      button: this.modelButton,
      align: 'left',
      items: agents.all().map((agent) => {
        const isCurrent = agent === this.agent;
        const isInstalled = Boolean(agent.getCommand());
        return {
          label: agent.label,
          active: isCurrent,
          disabled: !isInstalled,
          description: isInstalled
            ? null
            : `Not installed. ${agent.installHint}`,
          items: () => {
            const { models } = this.session ? this.session.state : {};
            if (isCurrent && models.length > 0) {
              return this.buildModelItems(agent, models);
            }
            const known = agents.getModels(agent, { cwd: this.cwd });
            return Array.isArray(known)
              ? this.buildModelItems(agent, known)
              : known.then((models) => this.buildModelItems(agent, models));
          },
        };
      }),
    });
  }

  buildModelItems(agent, models) {
    if (models.length === 0) return [{ label: 'No models', disabled: true }];
    const current =
      agent === this.agent
        ? this.session.state.model
        : agents.getPreferences(agent).model;
    const build = (models) =>
      models.map(({ value, displayName, description }) => ({
        label: displayName,
        description,
        active: value === current,
        onSelect: () => this.chooseModel(agent, value),
      }));

    // Agents that can use many providers have another submenu for each of them.
    const groups = [...new Set(models.map(({ group }) => group))];
    if (groups.length === 1) return build(models);
    return groups.map((group) => {
      const items = build(models.filter((model) => model.group === group));
      return {
        label: group,
        active: items.some(({ active }) => active),
        items,
      };
    });
  }

  openModeMenu() {
    this.toggleMenu({
      button: this.modeButton,
      align: 'left',
      items: this.session.state.modes.map(({ value, label, description }) => ({
        label,
        description,
        active: value === this.session.state.mode,
        onSelect: () => this.change('mode', value),
      })),
    });
  }

  openContext() {
    if (!this.session.isRunning()) return;
    this.togglePanel(
      ContextPanel,
      {
        onCompact: () => {
          this.closePanel();
          this.stickToEnd = true;
          this.session.compact();
        },
      },
      this.main,
    );
  }

  openSettings() {
    this.togglePanel(
      SettingsPanel,
      { onChange: (name, value) => this.change(name, value) },
      this.element,
    );
  }

  togglePanel(Panel, options, parent) {
    const isOpen = this.panel instanceof Panel;
    this.closePanel();
    if (isOpen) return;
    this.panel = new Panel({
      session: this.session,
      onClose: () => {
        this.closePanel();
        this.composer.focus();
      },
      ...options,
    });
    if (parent === this.main) {
      this.main.insertBefore(this.panel.element, this.composer.element);
    } else {
      parent.append(this.panel.element);
    }
  }

  closePanel() {
    if (!this.panel) return;
    this.panel.destroy();
    this.panel.element.remove();
    this.panel = null;
  }
};

function setMenuLabel(button, label) {
  if (button.dataset.label === label) return;
  button.dataset.label = label;
  button.replaceChildren(
    h('span', null, label),
    h('span.icon.icon-chevron-down'),
  );
}
