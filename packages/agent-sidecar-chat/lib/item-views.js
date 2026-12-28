const path = require('path');
const { EDIT_TOOLS } = require('./session');
const renderDiff = require('./diff-view');
const h = require('./dom');
const renderMarkdown = require('./markdown');
const buildSpinner = require('./spinner');

const { countChanges } = renderDiff;

const TOOLS = {
  Agent: ['Agent', 'organization'],
  Bash: ['Run', 'terminal'],
  Delete: ['Delete', 'trashcan'],
  Edit: ['Edit', 'pencil'],
  Glob: ['Find files', 'search'],
  Grep: ['Search', 'search'],
  Move: ['Move', 'file-symlink-file'],
  MultiEdit: ['Edit', 'pencil'],
  NotebookEdit: ['Edit', 'pencil'],
  Read: ['Read', 'file-text'],
  Skill: ['Skill', 'light-bulb'],
  Task: ['Agent', 'organization'],
  TodoWrite: ['To do', 'checklist'],
  WebFetch: ['Open', 'globe'],
  WebSearch: ['Search the web', 'globe'],
  Write: ['Write', 'pencil'],
};

// Build the view of an item of a session.
//
// Returns an {Object} with an `element` and a function `update`, which is called
// when the item has changed.
module.exports = function buildItemView(item, session) {
  const View = {
    user: UserView,
    text: TextView,
    thinking: ThinkingView,
    tool: ToolView,
    request: RequestView,
    notice: NoticeView,
  }[item.type];
  const view = new View(item, session);
  view.element.classList.add('agent-chat-item');
  view.update();
  return view;
};

class UserView {
  constructor(item) {
    this.element = h('div.agent-chat-user', null, item.text);
  }

  update() {}
}

class TextView {
  constructor(item) {
    this.item = item;
    this.element = h('div.agent-chat-text');
  }

  update() {
    const { text, streaming } = this.item;
    this.element.replaceChildren(
      renderMarkdown(text, { highlight: !streaming }),
    );
    this.element.classList.toggle('streaming', Boolean(streaming));
  }
}

class ThinkingView {
  constructor(item) {
    this.item = item;
    this.label = h('summary');
    this.body = h('div.agent-chat-text');
    this.element = h(
      'details.agent-chat-thinking',
      null,
      this.label,
      this.body,
    );
  }

  update() {
    this.label.textContent = this.item.streaming ? 'Thinking…' : 'Thoughts';
    this.body.replaceChildren(
      renderMarkdown(this.item.text, { highlight: false }),
    );
  }
}

class ToolView {
  constructor(item, session) {
    this.item = item;
    this.session = session;
    this.isEdit = EDIT_TOOLS.has(item.name);
    // Changes are what one wants to see. The rest is only interesting sometimes.
    this.open = this.isEdit || item.name === 'TodoWrite';

    const [name, icon] = getToolLabel(item.name);
    this.detail = h('span.agent-chat-tool-detail');
    this.counts = h('span.agent-chat-tool-counts');
    this.status = h('span.agent-chat-tool-status');
    this.header = h(
      'button.agent-chat-tool-header',
      { onClick: () => this.toggle() },
      h(`span.icon.icon-${icon}`, null, name),
      this.detail,
      this.counts,
      this.status,
    );
    this.body = h('div.agent-chat-tool-body');
    this.element = h('div.agent-chat-tool', null, this.header, this.body);
  }

  toggle() {
    this.open = !this.open;
    this.update();
  }

  update() {
    const { input, status, patch, isNew, steps } = this.item;

    const file = input.file_path || input.notebook_path;
    this.detail.replaceChildren(
      file
        ? buildFileLink(file, this.session.cwd)
        : getToolDetail(this.item.name, input),
    );

    const { added, removed } = countChanges(patch);
    const written =
      isNew && input.content ? input.content.split('\n').length : 0;
    this.counts.replaceChildren(
      ...[
        (added || written) > 0 && h('span.added', null, `+${added || written}`),
        removed > 0 && h('span.removed', null, `−${removed}`),
        steps > 0 && h('span', null, steps === 1 ? '1 step' : `${steps} steps`),
      ].filter(Boolean),
    );

    const icons = { done: 'check', failed: 'x' };
    this.status.className = `agent-chat-tool-status ${status}${
      icons[status] ? ` icon icon-${icons[status]}` : ''
    }`;
    const isBusy = status === 'writing' || status === 'running';
    if (!isBusy) {
      this.status.replaceChildren();
    } else if (!this.status.firstChild) {
      this.status.append(buildSpinner());
    }

    const content = this.open ? this.renderBody() : null;
    this.body.hidden = !content;
    this.body.replaceChildren(...(content ? [content].flat() : []));
    // Follow the text while it is being written.
    if (status === 'writing') this.body.scrollTop = this.body.scrollHeight;
    this.header.setAttribute('aria-expanded', String(this.open));
  }

  renderBody() {
    const { name, input, output, status, unsaved } = this.item;
    if (name === 'TodoWrite' && Array.isArray(input.todos)) {
      return h(
        'ul.agent-chat-todos',
        null,
        input.todos.map(({ content, status }) =>
          h(`li.${status.replace('_', '-')}`, null, content),
        ),
      );
    }

    const failure =
      status === 'failed' &&
      output &&
      h('pre.agent-chat-output.error', null, output);
    if (this.isEdit) {
      const parts = [
        unsaved &&
          h(
            'div.agent-chat-warning',
            null,
            'This file has unsaved changes in the editor, so the editor still shows those.',
          ),
        renderDiff(this.item),
        failure,
      ].filter(Boolean);
      return parts.length > 0 ? parts : null;
    }

    const command = name === 'Bash' && input.command;
    const parameters = !command && Object.keys(input).length > 0;
    return [
      command && h('pre.agent-chat-output', null, `$ ${command}`),
      parameters &&
        h('pre.agent-chat-output', null, JSON.stringify(input, null, 2)),
      failure || (output && h('pre.agent-chat-output', null, output)),
    ].filter(Boolean);
  }
}

class RequestView {
  constructor(item, session) {
    this.item = item;
    this.session = session;
    this.element = h(`div.agent-chat-request.${item.kind}`);
  }

  update() {
    // Only an answer changes a request.
    if (this.rendered === (this.item.answer || null)) return;
    this.rendered = this.item.answer || null;
    this.element.classList.toggle('answered', Boolean(this.item.answer));

    const render = {
      permission: () => this.renderPermission(),
      plan: () => this.renderPlan(),
      question: () => this.renderQuestions(),
    }[this.item.kind];
    this.element.replaceChildren(...render().filter(Boolean));
  }

  answer(answer, options) {
    this.session.answer(this.item, { answer, ...options });
  }

  renderAnswer() {
    return h('div.agent-chat-answer', null, this.item.answer);
  }

  renderPermission() {
    const { toolName, input, reason, answer, always } = this.item;
    const file = input.file_path || input.notebook_path;
    const question = file
      ? [
          `${getToolLabel(toolName)[0]} `,
          buildFileLink(file, this.session.cwd),
          '?',
        ]
      : [
          toolName === 'Bash'
            ? 'Run this command?'
            : `Use ${getToolLabel(toolName)[0]}?`,
        ];
    const detail = file
      ? null
      : input.command || JSON.stringify(input, null, 2);

    return [
      h('div.agent-chat-request-title', null, question),
      // The tool it belongs to shows this as well.
      detail && !answer && h('pre.agent-chat-output', null, detail),
      reason && !answer && h('div.agent-chat-reason', null, reason),
      answer
        ? this.renderAnswer()
        : h(
            'div.agent-chat-buttons',
            null,
            button(
              'Allow',
              () => this.answer('Allowed', { allow: true }),
              'primary',
            ),
            always &&
              button(always, () =>
                this.answer('Always allowed', { allow: true, always: true }),
              ),
            button('Deny', () => this.answer('Denied')),
          ),
    ];
  }

  renderPlan() {
    const { input, answer } = this.item;
    const accept = (mode) => () =>
      this.answer('Plan accepted', { allow: true, mode });
    return [
      h('div.agent-chat-request-title', null, 'Go ahead with this plan?'),
      input.plan &&
        h(
          'div.agent-chat-text.agent-chat-plan',
          null,
          renderMarkdown(input.plan),
        ),
      answer
        ? this.renderAnswer()
        : h(
            'div.agent-chat-buttons',
            null,
            button('Accept and allow edits', accept('acceptEdits'), 'primary'),
            button('Accept and ask before edits', accept('default')),
            button('Keep planning', () =>
              this.answer('Kept planning', {
                message: 'The user wants to keep planning.',
              }),
            ),
          ),
    ];
  }

  renderQuestions() {
    const { questions = [], answer } = this.item;
    if (answer) {
      return [
        ...questions.map(({ question }) =>
          h('div.agent-chat-request-title', null, question),
        ),
        this.renderAnswer(),
      ];
    }

    const choices = questions.map(() => new Set());
    const others = [];
    const getAnswer = (index) => ({
      selected: [...choices[index]],
      other: others[index].value.trim(),
    });
    const hasAnswer = (_, index) => {
      const { selected, other } = getAnswer(index);
      return selected.length > 0 || other !== '';
    };
    const submit = button(
      'Answer',
      () => {
        const answers = questions.map((_, index) => getAnswer(index));
        const text = answers.map(({ selected, other }) =>
          [...selected, other].filter(Boolean).join(', '),
        );
        this.answer(text.join(' · '), { allow: true, answers });
      },
      'primary',
    );
    const refresh = () => {
      submit.disabled = !questions.every(hasAnswer);
    };

    const elements = questions.map(
      ({ question, options, multiSelect }, index) => {
        const buttons = options.map(({ label, description }) => {
          const element = h(
            'button.agent-chat-option',
            {
              'aria-pressed': 'false',
              onClick: () => {
                const selected = !choices[index].has(label);
                if (!multiSelect) choices[index].clear();
                choices[index][selected ? 'add' : 'delete'](label);
                for (const other of buttons) {
                  other.setAttribute(
                    'aria-pressed',
                    String(choices[index].has(other.dataset.label)),
                  );
                }
                refresh();
              },
            },
            h('span', null, label),
            description &&
              h('span.agent-chat-option-description', null, description),
          );
          element.dataset.label = label;
          return element;
        });
        others[index] = h('input.input-text.native-key-bindings', {
          type: 'text',
          placeholder: options.length > 0 ? 'Something else' : 'Your answer',
          onInput: refresh,
        });
        return h(
          'div.agent-chat-question',
          null,
          h('div.agent-chat-request-title', null, question),
          buttons,
          others[index],
        );
      },
    );
    refresh();
    return [...elements, h('div.agent-chat-buttons', null, submit)];
  }
}

class NoticeView {
  constructor(item) {
    this.element = h(`div.agent-chat-notice.${item.level}`, null, item.text);
    if (item.level === 'login') {
      this.element.append(
        ' Open the terminal, run ',
        h('code', null, item.command || 'claude'),
        ' and sign in there. Then send your message again.',
        h(
          'div.agent-chat-buttons',
          null,
          button('Open the terminal', () =>
            atom.commands.dispatch(
              atom.workspace.getElement(),
              'agent-sidecar:open-terminal',
            ),
          ),
        ),
      );
    }
  }

  update() {}
}

function button(label, onClick, type) {
  return h(`button.btn${type ? `.btn-${type}` : ''}`, { onClick }, label);
}

function buildFileLink(file, cwd) {
  const relative = path.relative(cwd, file);
  const isInside = relative && !relative.startsWith('..');
  return h(
    'a.agent-chat-file',
    {
      title: file,
      onClick: (event) => {
        event.preventDefault();
        event.stopPropagation();
        atom.workspace.open(file);
      },
    },
    isInside ? relative : file,
  );
}

function getToolLabel(name) {
  if (TOOLS[name]) return TOOLS[name];
  const [, server, tool] = name.match(/^mcp__(.+?)__(.+)$/) || [];
  return server ? [`${server}: ${tool}`, 'plug'] : [name, 'tools'];
}

function getToolDetail(name, input) {
  return String(
    input.description ||
      input.command ||
      input.pattern ||
      input.query ||
      input.url ||
      input.skill ||
      input.path ||
      '',
  );
}
