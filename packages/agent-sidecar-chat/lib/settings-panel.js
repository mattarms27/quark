const h = require('./dom');

const COMPACT_SIZES = [100, 150, 200, 300, 400, 500, 750, 1000];

// The settings of a session, including the MCP servers it is connected to.
module.exports = class SettingsPanel {
  constructor({ session, onChange, onClose }) {
    this.session = session;
    this.onChange = onChange;
    this.servers = h('div.agent-chat-servers', null, 'Loading…');
    this.serverError = h('div.agent-chat-warning', { hidden: true });
    this.controls = h('div');

    this.element = h(
      'div.agent-chat-settings',
      null,
      h(
        'div.agent-chat-panel-header',
        null,
        h('span', null, 'Settings'),
        h('button.agent-chat-icon-button.icon.icon-x', {
          'aria-label': 'Close',
          onClick: onClose,
        }),
      ),
      this.controls,
      h('div.agent-chat-section', null, 'MCP servers'),
      this.serverError,
      this.servers,
      this.buildServerForm(),
      h('div.agent-chat-section', null, 'Editing'),
      buildToggle(
        'agent-sidecar-chat.animateEdits',
        'Type out edits in the open file',
      ),
      buildToggle(
        'agent-sidecar-chat.followEdits',
        'Scroll to edits as they happen',
      ),
      (this.accountSection = h(
        'div',
        null,
        h('div.agent-chat-section', null, 'Account'),
        (this.account = h('div.agent-chat-hint')),
      )),
    );

    this.stateSubscription = session.onDidChangeState(() => this.renderState());
    this.renderState();
    this.loadServers();
  }

  destroy() {
    this.stateSubscription.dispose();
    clearTimeout(this.timer);
    this.destroyed = true;
  }

  renderState() {
    const {
      models,
      model,
      efforts,
      effort,
      compactAt,
      modes,
      mode,
      account,
      features,
      status,
    } = this.session.state;
    // Rendering again would close a menu that is open.
    const key = JSON.stringify([
      models,
      model,
      efforts,
      effort,
      compactAt,
      modes,
      mode,
      account,
    ]);
    if (key !== this.renderedKey) {
      this.renderedKey = key;
      this.controls.replaceChildren(
        buildSelect({
          label: 'Model',
          value: model,
          options: models.map(({ value, displayName }) => [value, displayName]),
          onChange: (value) => this.change('model', value),
        }),
        ...(efforts.length > 0 ? [this.buildEffort(efforts, effort)] : []),
        buildSelect({
          label: 'Mode',
          value: mode,
          options: modes.map(({ value, label }) => [value, label]),
          onChange: (value) => this.change('mode', value),
        }),
        ...(features.compactAt ? this.buildContextSize(compactAt) : []),
      );
      this.account.textContent = account || 'Unknown';
      this.accountSection.hidden = !account;
    }

    if (status === 'ready' && this.wasStarting) this.loadServers();
    this.wasStarting = status === 'starting';
  }

  buildEffort(efforts, effort) {
    const { defaultEffort } = this.session.state.features;
    return buildSelect({
      label: 'Effort',
      value: effort || '',
      options: [
        ...(defaultEffort ? [['', 'Default']] : []),
        ...efforts.map((level) => [
          level,
          level[0].toUpperCase() + level.slice(1),
        ]),
      ],
      onChange: (value) => this.change('effort', value || null),
    });
  }

  buildContextSize(compactAt) {
    return [
      buildSelect({
        label: 'Context size',
        value: compactAt || '',
        options: [
          ['', 'Default'],
          ...COMPACT_SIZES.map((size) => [
            size * 1000,
            size === 1000 ? '1M tokens' : `${size}k tokens`,
          ]),
        ],
        onChange: (value) =>
          this.change('compactAt', value ? Number(value) : null),
      }),
      h(
        'div.agent-chat-hint',
        null,
        "The conversation is summarized when it gets this long. It can't be more than the model allows; some models are listed twice, with a larger size.",
      ),
    ];
  }

  change(name, value) {
    this.onChange(name, value);
  }

  async loadServers() {
    clearTimeout(this.timer);
    let servers;
    try {
      servers = await this.session.getMcpServers();
    } catch (error) {
      if (!this.destroyed)
        this.servers.textContent = 'These could not be read.';
      return;
    }
    if (this.destroyed) return;
    this.renderServers(servers);
    if (servers.some(({ status }) => status === 'pending')) {
      this.timer = setTimeout(() => this.loadServers(), 2000);
    }
  }

  renderServers(servers) {
    if (servers.length === 0) {
      this.servers.replaceChildren(
        h('div.agent-chat-hint', null, 'There are none yet.'),
      );
      return;
    }
    this.servers.replaceChildren(
      ...servers.map((server) => {
        const { name, status, error, scope, tools, signInHint } = server;
        const labels = {
          connected: tools ? `${tools.length} tools` : 'Connected',
          disabled: 'Off',
          failed: 'Failed',
          'needs-auth': 'Needs sign-in',
          pending: 'Connecting…',
        };
        return h(
          'div.agent-chat-server',
          null,
          h(
            'label',
            null,
            server.canToggle &&
              h('input.input-toggle', {
                type: 'checkbox',
                checked: status !== 'disabled',
                onChange: ({ target }) =>
                  this.changeServer(() =>
                    this.session.setMcpServerEnabled(name, target.checked),
                  ),
              }),
            h('span.agent-chat-server-name', { title: scope }, name),
          ),
          h(`span.agent-chat-server-status.${status}`, null, labels[status]),
          server.canReconnect &&
            (status === 'failed' || status === 'connected') &&
            h('button.agent-chat-icon-button.icon.icon-sync', {
              'aria-label': `Reconnect ${name}`,
              title: 'Reconnect',
              onClick: () =>
                this.changeServer(() => this.session.reconnectMcpServer(name)),
            }),
          server.canRemove &&
            h('button.agent-chat-icon-button.icon.icon-trashcan', {
              'aria-label': `Remove ${name}`,
              title: 'Remove',
              onClick: () => this.removeServer(name, scope),
            }),
          status === 'failed' &&
            error &&
            h('div.agent-chat-hint.error', null, error),
          status === 'needs-auth' && h('div.agent-chat-hint', null, signInHint),
        );
      }),
    );
  }

  async changeServer(callback) {
    this.serverError.hidden = true;
    try {
      await callback();
    } catch (error) {
      if (this.destroyed) return;
      this.serverError.textContent = error.message;
      this.serverError.hidden = false;
    }
    if (!this.destroyed) await this.loadServers();
  }

  removeServer(name, scope) {
    atom.confirm(
      {
        message: `Remove the MCP server ${name}?`,
        detail: `This removes it from the configuration of ${this.session.constructor.label}.`,
        buttons: ['Remove', 'Cancel'],
      },
      (response) => {
        if (response !== 0 || this.destroyed) return;
        this.changeServer(() => this.session.removeMcpServer({ name, scope }));
      },
    );
  }

  buildServerForm() {
    const name = h('input.input-text.native-key-bindings', {
      type: 'text',
      placeholder: 'Name',
    });
    const target = h('input.input-text.native-key-bindings', {
      type: 'text',
      placeholder: 'URL or command',
    });
    const scope = h(
      'select.input-select',
      { 'aria-label': 'Where to add it' },
      this.session.state.features.mcpScopes.map(([value, label]) =>
        h('option', { value }, label),
      ),
    );
    const add = h(
      'button.btn',
      {
        disabled: true,
        onClick: async () => {
          add.disabled = true;
          let added = false;
          await this.changeServer(async () => {
            await this.session.addMcpServer({
              name: name.value.trim(),
              target: target.value.trim(),
              scope: scope.value,
            });
            added = true;
          });
          if (added) name.value = target.value = '';
          refresh();
        },
      },
      'Add server',
    );
    const refresh = () => {
      add.disabled =
        !/^[\w-]+$/.test(name.value.trim()) || !target.value.trim();
    };
    name.addEventListener('input', refresh);
    target.addEventListener('input', refresh);
    return h('div.agent-chat-server-form', null, name, target, scope, add);
  }
};

function buildSelect({ label, value, options, onChange }) {
  const select = h(
    'select.input-select',
    { onChange: (event) => onChange(event.target.value) },
    options.map(([value, label]) => h('option', { value }, label)),
  );
  select.value = value;
  return h('label.agent-chat-setting', null, h('span', null, label), select);
}

function buildToggle(key, label) {
  return h(
    'label.agent-chat-toggle',
    null,
    h('input.input-toggle', {
      type: 'checkbox',
      checked: atom.config.get(key),
      onChange: (event) => atom.config.set(key, event.target.checked),
    }),
    label,
  );
}
