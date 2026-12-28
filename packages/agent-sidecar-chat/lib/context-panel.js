const { formatTokens } = require('./session');
const h = require('./dom');

// Shows what the context consists of.
module.exports = class ContextPanel {
  constructor({ session, onClose, onCompact }) {
    this.session = session;
    this.body = h('div', null, 'Counting…');
    this.element = h(
      'div.agent-chat-panel',
      null,
      h(
        'div.agent-chat-panel-header',
        null,
        h('span', null, 'Context'),
        h('button.agent-chat-icon-button.icon.icon-x', {
          'aria-label': 'Close',
          onClick: onClose,
        }),
      ),
      this.body,
      h(
        'div.agent-chat-buttons',
        null,
        h('button.btn', { onClick: onCompact }, 'Summarize now'),
      ),
    );
    this.load();
  }

  destroy() {}

  async load() {
    try {
      const usage = await this.session.getContextUsage();
      if (usage) {
        this.render(usage);
      } else {
        this.body.textContent = 'Nothing has been said yet.';
      }
    } catch (error) {
      this.body.textContent = `The usage could not be read: ${error.message}`;
    }
  }

  render(usage) {
    const { cost } = this.session.state;
    const { totalTokens, maxTokens, percentage, isAutoCompactEnabled } = usage;
    const used = (usage.categories || [])
      .filter(
        ({ name, isDeferred, tokens }) =>
          tokens > 0 &&
          !isDeferred &&
          !/^(free space|autocompact buffer)/i.test(name),
      )
      .sort((a, b) => b.tokens - a.tokens);
    this.body.replaceChildren(
      h(
        'div.agent-chat-context-total',
        null,
        `${formatTokens(totalTokens)} of ${formatTokens(maxTokens)} tokens (${Math.round(percentage)}%)`,
      ),
      buildBar(totalTokens / maxTokens),
      ...used.map(({ name, tokens }) =>
        h(
          'div.agent-chat-context-category',
          null,
          h('span', null, name),
          h('span', null, formatTokens(tokens)),
          buildBar(tokens / maxTokens),
        ),
      ),
      ...(cost && cost.amount > 0
        ? [
            h(
              'div.agent-chat-hint',
              null,
              `This chat has cost about ${cost.amount.toFixed(2)} ${cost.currency} so far.`,
            ),
          ]
        : []),
      ...(isAutoCompactEnabled && usage.autoCompactThreshold
        ? [
            h(
              'div.agent-chat-hint',
              null,
              `The conversation is summarized at ${formatTokens(usage.autoCompactThreshold)} tokens.`,
            ),
          ]
        : []),
    );
  }
};

function buildBar(share) {
  const fill = h('span');
  fill.style.width = `${Math.min(100, share * 100)}%`;
  return h('div.agent-chat-bar', null, fill);
}
