const { CompositeDisposable, Disposable, TextEditor } = require('atom');
const h = require('./dom');

const MAXIMUM_LINES = 10;
const MAXIMUM_SUGGESTIONS = 50;

// Where messages are written, with suggestions for slash commands.
module.exports = class Composer {
  constructor({ getCommands, onSubmit }) {
    this.getCommands = getCommands;
    this.onSubmit = onSubmit;
    this.suggestions = [];

    // An editor from `atom.workspace.buildTextEditor` would use the settings for
    // code, which turn wrapping off by default.
    this.editor = new TextEditor({
      autoHeight: false,
      lineNumberGutterVisible: false,
      placeholderText: 'Ask for a change, or type / for commands',
      softWrapped: true,
    });
    this.list = h('div.agent-chat-suggestions', {
      hidden: true,
      role: 'listbox',
      // Keep the focus in the editor.
      onMousedown: (event) => event.preventDefault(),
    });
    this.element = h(
      'div.agent-chat-composer',
      null,
      this.list,
      this.editor.getElement(),
    );

    const handle = (callback) => (event) => {
      event.stopPropagation();
      callback();
    };
    // Changing sizes while they are being observed is an error.
    const resizeObserver = new ResizeObserver(() =>
      requestAnimationFrame(() => this.updateHeight()),
    );
    resizeObserver.observe(this.element);
    this.subscriptions = new CompositeDisposable(
      new Disposable(() => resizeObserver.disconnect()),
      this.editor.onDidChange(() => this.updateHeight()),
      this.editor.onDidChangeCursorPosition(() => this.updateSuggestions()),
      this.editor.getBuffer().onDidChangeText(() => this.updateSuggestions()),
      atom.commands.add(this.element, {
        'agent-sidecar-chat:send': handle(() => this.submit()),
        'agent-sidecar-chat:next-suggestion': handle(() => this.select(1)),
        'agent-sidecar-chat:previous-suggestion': handle(() => this.select(-1)),
        'agent-sidecar-chat:accept-suggestion': handle(() => this.accept()),
        'agent-sidecar-chat:hide-suggestions': handle(() => this.hide()),
      }),
    );
  }

  destroy() {
    this.subscriptions.dispose();
    this.editor.destroy();
  }

  focus() {
    this.editor.getElement().focus();
  }

  submit() {
    const text = this.editor.getText().trim();
    if (text && this.onSubmit(text) !== false) this.editor.setText('');
  }

  updateHeight() {
    if (this.editor.isDestroyed()) return;
    const lineHeight = this.editor.getLineHeightInPixels();
    if (!lineHeight) return;
    const lines = Math.min(
      MAXIMUM_LINES,
      Math.max(2, this.editor.getScreenLineCount()),
    );
    this.editor.getElement().style.height = `${lines * lineHeight}px`;
  }

  // Suggest commands while the name of one is being typed.
  updateSuggestions() {
    const [, query] = this.editor.getText().match(/^\/(\S*)$/) || [];
    if (query === undefined) {
      this.hide();
      return;
    }
    const search = query.toLowerCase();
    const matches = this.getCommands()
      .map((command) => ({ command, rank: rankCommand(command, search) }))
      .filter(({ rank }) => rank !== null)
      .sort((a, b) => a.rank - b.rank)
      .map(({ command }) => command);
    this.suggestions = matches.slice(0, MAXIMUM_SUGGESTIONS);
    this.selected = 0;
    this.renderSuggestions();
  }

  renderSuggestions() {
    const isShown = this.suggestions.length > 0;
    this.list.hidden = !isShown;
    this.element.classList.toggle('has-suggestions', isShown);
    this.list.replaceChildren(
      ...this.suggestions.map((command, index) =>
        h(
          `button.agent-chat-suggestion${
            index === this.selected ? '.selected' : ''
          }`,
          {
            role: 'option',
            onClick: () => {
              this.selected = index;
              this.accept();
            },
          },
          h(
            'span.agent-chat-suggestion-name',
            null,
            `/${command.name}`,
            command.argumentHint &&
              h(
                'span.agent-chat-suggestion-hint',
                null,
                ` ${command.argumentHint}`,
              ),
          ),
          h(
            'span.agent-chat-suggestion-description',
            null,
            command.description,
          ),
        ),
      ),
    );
    const selected = this.list.children[this.selected];
    if (selected) selected.scrollIntoView({ block: 'nearest' });
  }

  select(offset) {
    const { length } = this.suggestions;
    this.selected = (this.selected + offset + length) % length;
    this.renderSuggestions();
  }

  // Run the command, or leave it to the user to add what it asks for.
  accept() {
    const command = this.suggestions[this.selected];
    if (!command) return;
    this.editor.setText(`/${command.name}${command.argumentHint ? ' ' : ''}`);
    this.editor.moveToBottom();
    this.hide();
    if (!command.argumentHint) this.submit();
  }

  hide() {
    this.suggestions = [];
    this.renderSuggestions();
  }
};

function rankCommand({ name, aliases = [] }, search) {
  const names = [name, ...aliases].map((name) => name.toLowerCase());
  if (names.includes(search)) return 0;
  if (names[0].startsWith(search)) return 1;
  if (names.some((name) => name.startsWith(search))) return 2;
  return names.some((name) => name.includes(search)) ? 3 : null;
}
