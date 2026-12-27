const h = require('./dom');

const COMPACT_SIZES = [100, 150, 200, 300, 400, 500, 750, 1000];

// The settings of a session, including the MCP servers it is connected to.
module.exports = class SettingsPanel {
  constructor({ session, modes, onChange, onClose }) {
    this.session = session;
    this.modes = modes;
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
          onClick: onClose
        })
      ),
      this.controls,
      h('div.agent-chat-section', null, 'MCP servers'),
      this.serverError,
      this.servers,
      this.buildServerForm(),
      h('div.agent-chat-section', null, 'Editing'),
      buildToggle(
        'agent-sidecar-chat.animateEdits',
        'Type out edits in the open file'
      ),
      buildToggle(
        'agent-sidecar-chat.followEdits',
        'Scroll to edits as they happen'
      ),
      h('div.agent-chat-section', null, 'Account'),
      (this.account = h('div.agent-chat-hint'))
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
    const { models, model, effort, compactAt, mode, account, status } =
      this.session.state;
    // Rendering again would close a menu that is open.
    const key = JSON.stringify([models, model, effort, compactAt, mode, account]);
    if (key !== this.renderedKey) {
      this.renderedKey = key;
      const { supportedEffortLevels: efforts = [] } =
        models.find(({ value }) => value === model) || {};

      this.controls.replaceChildren(
        buildSelect({
          label: 'Model',
          value: model,
          options: models.map(({ value, displayName }) => [value, displayName]),
          onChange: value => this.change('model', value)
        }),
        buildSelect({
          label: 'Effort',
          value: effort || '',
          disabled: efforts.length === 0,
          options: [
            ['', 'Default'],
            // The highest level can't be stored in the settings of Claude Code.
            ...efforts
              .filter(level => level !== 'max')
              .map(level => [level, level[0].toUpperCase() + level.slice(1)])
          ],
          onChange: value => this.change('effort', value || null)
        }),
        buildSelect({
          label: 'Permissions',
          value: mode,
          options: this.modes.map(({ value, label }) => [value, label]),
          onChange: value => this.change('mode', value)
        }),
        buildSelect({
          label: 'Context size',
          value: compactAt || '',
          options: [
            ['', 'Default'],
            ...COMPACT_SIZES.map(size => [
              size * 1000,
              size === 1000 ? '1M tokens' : `${size}k tokens`
            ])
          ],
          onChange: value =>
            this.change('compactAt', value ? Number(value) : null)
        }),
        h(
          'div.agent-chat-hint',
          null,
          'The conversation is summarized when it gets this long. It can\'t be more than the model allows; some models are listed twice, with a larger size.'
        )
      );

      const { email, organization, subscriptionType, apiKeySource } =
        account || {};
      const usesKey = apiKeySource && !/^(none|oauth)$/.test(apiKeySource);
      this.account.textContent = account
        ? [
            email,
            organization,
            usesKey
              ? 'Uses an API key, which is billed separately'
              : subscriptionType && `${subscriptionType} subscription`
          ]
            .filter(Boolean)
            .join(' · ') || 'Signed in'
        : 'Unknown';
    }

    if (status === 'ready' && this.wasStarting) this.loadServers();
    this.wasStarting = status === 'starting';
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
      if (!this.destroyed) this.servers.textContent = 'Claude Code is not running.';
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
        h('div.agent-chat-hint', null, 'There are none yet.')
      );
      return;
    }
    this.servers.replaceChildren(
      ...servers.map(({ name, status, error, scope, tools }) => {
        const labels = {
          connected: tools ? `${tools.length} tools` : 'Connected',
          disabled: 'Off',
          failed: 'Failed',
          'needs-auth': 'Needs sign-in',
          pending: 'Connecting…'
        };
        const canRemove = ['user', 'local', 'project'].includes(scope);
        return h(
          'div.agent-chat-server',
          null,
          h(
            'label',
            null,
            h('input.input-toggle', {
              type: 'checkbox',
              checked: status !== 'disabled',
              onChange: ({ target }) =>
                this.changeServer(() =>
                  this.session.setMcpServerEnabled(name, target.checked)
                )
            }),
            h('span.agent-chat-server-name', { title: scope }, name)
          ),
          h(`span.agent-chat-server-status.${status}`, null, labels[status]),
          (status === 'failed' || status === 'connected') &&
            h('button.agent-chat-icon-button.icon.icon-sync', {
              'aria-label': `Reconnect ${name}`,
              title: 'Reconnect',
              onClick: () =>
                this.changeServer(() => this.session.reconnectMcpServer(name))
            }),
          canRemove &&
            h('button.agent-chat-icon-button.icon.icon-trashcan', {
              'aria-label': `Remove ${name}`,
              title: 'Remove',
              onClick: () => this.removeServer(name, scope)
            }),
          status === 'failed' &&
            error &&
            h('div.agent-chat-hint.error', null, error),
          status === 'needs-auth' &&
            h(
              'div.agent-chat-hint',
              null,
              'Run claude in the terminal and use /mcp there to sign in.'
            )
        );
      })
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
        detail: 'This removes it from the configuration of Claude Code.',
        buttons: ['Remove', 'Cancel']
      },
      response => {
        if (response !== 0 || this.destroyed) return;
        this.changeServer(() => this.session.removeMcpServer({ name, scope }));
      }
    );
  }

  buildServerForm() {
    const name = h('input.input-text.native-key-bindings', {
      type: 'text',
      placeholder: 'Name'
    });
    const target = h('input.input-text.native-key-bindings', {
      type: 'text',
      placeholder: 'URL or command'
    });
    const scope = h(
      'select.input-select',
      { 'aria-label': 'Where to add it' },
      h('option', { value: 'local' }, 'Only me, in this project'),
      h('option', { value: 'user' }, 'Only me, everywhere'),
      h('option', { value: 'project' }, 'Everyone in this project')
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
              scope: scope.value
            });
            added = true;
          });
          if (added) name.value = target.value = '';
          refresh();
        }
      },
      'Add server'
    );
    const refresh = () => {
      add.disabled = !/^[\w-]+$/.test(name.value.trim()) || !target.value.trim();
    };
    name.addEventListener('input', refresh);
    target.addEventListener('input', refresh);
    return h('div.agent-chat-server-form', null, name, target, scope, add);
  }
};

function buildSelect({ label, value, options, disabled, onChange }) {
  const select = h(
    'select.input-select',
    { disabled, onChange: event => onChange(event.target.value) },
    options.map(([value, label]) => h('option', { value }, label))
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
      onChange: event => atom.config.set(key, event.target.checked)
    }),
    label
  );
}
