const { CompositeDisposable, TextEditor } = require('atom');

// Asks for the name and the command of a shortcut.
//
// * `shortcut` (optional) The shortcut to change, instead of adding one.
// * `onSave` Called with the new `name` and `command`. If it throws an error, that
//   is shown and the dialog stays open.
// * `onDelete` Called to delete the shortcut, in the same way.
module.exports = class ShortcutDialog {
  constructor({ shortcut, onSave, onDelete }) {
    this.onSave = onSave;
    this.previousFocus = document.activeElement;

    this.element = document.createElement('div');
    this.element.classList.add('agent-sidecar-shortcut-dialog');
    this.element.setAttribute('role', 'dialog');

    const title = document.createElement('h1');
    title.textContent = shortcut
      ? 'Edit command shortcut'
      : 'Add command shortcut';
    this.element.setAttribute('aria-label', title.textContent);

    this.nameEditor = buildEditor('Development server', shortcut?.name);
    this.commandEditor = buildEditor('pnpm dev', shortcut?.command);
    this.commandEditor.getElement().classList.add('command');

    this.error = document.createElement('p');
    this.error.classList.add('text-error');
    this.error.setAttribute('role', 'alert');
    this.error.hidden = true;

    const buttons = document.createElement('div');
    buttons.classList.add('agent-sidecar-shortcut-buttons');
    if (shortcut) {
      const deleteButton = buildButton('Delete', () => this.attempt(onDelete));
      deleteButton.classList.add('btn-error');
      buttons.append(deleteButton);
    }
    const saveButton = buildButton(shortcut ? 'Save' : 'Add', () =>
      this.save(),
    );
    saveButton.classList.add('btn-primary');
    buttons.append(
      buildButton('Cancel', () => this.close()),
      saveButton,
    );

    this.element.append(
      title,
      buildField('Name', this.nameEditor),
      buildField('Command', this.commandEditor),
      this.error,
      buttons,
    );

    const handle = (callback) => (event) => {
      event.stopPropagation();
      callback();
    };
    this.subscriptions = new CompositeDisposable(
      atom.commands.add(this.element, {
        'core:confirm': handle(() => this.save()),
        'core:cancel': handle(() => this.close()),
        'core:focus-next': handle(() => this.moveFocus(1)),
        'core:focus-previous': handle(() => this.moveFocus(-1)),
      }),
    );
    this.panel = atom.workspace.addModalPanel({ item: this.element });
    this.nameEditor.getElement().focus();
    this.nameEditor.selectAll();
  }

  // The browser would skip the text fields, which can't be reached with tab.
  moveFocus(offset) {
    const elements = [
      ...this.element.querySelectorAll('atom-text-editor, button'),
    ];
    const index = elements.findIndex((element) =>
      element.contains(document.activeElement),
    );
    elements[(index + offset + elements.length) % elements.length].focus();
  }

  save() {
    const name = this.nameEditor.getText().trim();
    // Text from the clipboard can have line breaks.
    const command = this.commandEditor
      .getText()
      .replace(/\p{Cc}+/gu, ' ')
      .trim();
    if (!name || !command) {
      const [editor, field] = name
        ? [this.commandEditor, 'a command']
        : [this.nameEditor, 'a name'];
      this.showError(`The shortcut needs ${field}.`);
      editor.getElement().focus();
      return;
    }
    this.attempt(() => this.onSave({ name, command }));
  }

  attempt(callback) {
    try {
      callback();
    } catch (error) {
      this.showError(error.message);
      return;
    }
    this.close();
  }

  showError(message) {
    this.error.textContent = message;
    this.error.hidden = false;
  }

  close() {
    if (this.isClosed) return;
    this.isClosed = true;
    this.subscriptions.dispose();
    this.panel.destroy();
    this.nameEditor.destroy();
    this.commandEditor.destroy();
    // Nothing has the focus after choosing an item of a menu.
    if (
      this.previousFocus.isConnected &&
      this.previousFocus !== document.body
    ) {
      this.previousFocus.focus();
    } else {
      atom.workspace.getActivePane().activate();
    }
  }
};

function buildEditor(placeholderText, text = '') {
  const editor = new TextEditor({ mini: true, placeholderText });
  editor.setText(text);
  return editor;
}

function buildField(name, editor) {
  const field = document.createElement('div');
  field.classList.add('agent-sidecar-shortcut-field');
  const label = document.createElement('label');
  label.textContent = name;
  label.addEventListener('click', () => editor.getElement().focus());
  field.append(label, editor.getElement());
  return field;
}

function buildButton(label, onClick) {
  const button = document.createElement('button');
  button.classList.add('btn');
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}
