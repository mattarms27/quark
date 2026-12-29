const { CompositeDisposable, Disposable } = require('atom');
const renderNotes = require('./render-notes');

const MEGABYTE = 1000 * 1000;

// Shows the state of an update on top of the workspace.
//
// * `state` What the main process has sent, see `update-manager.js`.
// * `run` Called with the name of what the main process should do.
// * `onClose` Called when the user is done with it.
module.exports = class UpdatePanel {
  constructor({ state, run, onClose }) {
    this.run = run;
    this.close = onClose;
    this.previousFocus = document.activeElement;

    this.element = document.createElement('div');
    this.element.classList.add('updates-panel');
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-labelledby', 'updates-panel-title');
    this.element.tabIndex = -1;

    const handle = (callback) => (event) => {
      event.stopPropagation();
      callback();
    };
    this.subscriptions = new CompositeDisposable(
      atom.commands.add(this.element, {
        'core:cancel': handle(() => this.close()),
        'core:focus-next': handle(() => this.moveFocus(1)),
        'core:focus-previous': handle(() => this.moveFocus(-1)),
      }),
    );
    this.panel = atom.workspace.addModalPanel({ item: this.element });
    this.update(state);
    // It can appear while someone is typing, so no button has the focus.
    this.element.focus();

    // When the app starts, the workspace still gives the focus to its parts.
    const keepFocus = ({ target }) => {
      if (this.element.contains(target)) return;
      this.previousFocus = target;
      this.element.focus();
    };
    document.addEventListener('focusin', keepFocus);
    this.subscriptions.add(
      new Disposable(() => document.removeEventListener('focusin', keepFocus)),
      // Another one, such as the command palette, takes its place.
      this.panel.onDidChangeVisible((isVisible) => {
        if (!isVisible) this.close();
      }),
    );
  }

  destroy() {
    this.subscriptions.dispose();
    const wasVisible = this.panel.isVisible();
    this.panel.destroy();
    if (!wasVisible) return;
    if (
      this.previousFocus &&
      this.previousFocus.isConnected &&
      this.previousFocus !== document.body
    ) {
      this.previousFocus.focus();
    } else {
      atom.workspace.getActivePane().activate();
    }
  }

  moveFocus(offset) {
    const buttons = [...this.element.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    const next = index === -1 && offset < 0 ? -1 : index + offset;
    buttons.at(next % buttons.length).focus();
  }

  update(state) {
    // Keep the buttons in place while only the progress changes.
    if (state.status === 'downloading' && this.status === 'downloading') {
      this.updateProgress(state);
      return;
    }
    this.status = state.status;
    const hadFocus = this.element.contains(document.activeElement);
    this.element.replaceChildren(...this.render(state));
    if (hadFocus) this.element.focus();
  }

  updateProgress({ received, update }) {
    const { size } = update.download;
    this.progress.max = size;
    this.progress.value = received;
    this.details.textContent = `${toMegabytes(received)} of ${toMegabytes(size)} MB`;
  }

  render(state) {
    const { status, version, update, problem, error } = state;
    const close = () => this.close();
    const run = (action) => () => this.run(action);

    switch (status) {
      case 'available':
        return [
          buildTitle(`Quark ${update.version} is available`),
          buildText(
            problem
              ? `You have version ${version}.`
              : `You have version ${version}. Quark can download and install the new one for you.`,
          ),
          ...buildNotes(update.notes),
          problem && buildText(problem, 'text-warning'),
          buildButtons(
            buildButton('Skip this version', () => {
              this.run('skip');
              this.close();
            }),
            buildButton('Not now', close),
            problem
              ? buildButton('Open download page', run('open-page'), 'primary')
              : buildButton('Update', run('download'), 'primary'),
          ),
        ].filter(Boolean);

      case 'downloading': {
        this.progress = document.createElement('progress');
        this.details = buildText('', 'updates-panel-details');
        this.updateProgress(state);
        return [
          buildTitle(`Downloading Quark ${update.version}`),
          this.progress,
          this.details,
          buildButtons(
            buildButton('Cancel', run('cancel')),
            buildButton('Continue in background', close, 'primary'),
          ),
        ];
      }

      case 'preparing':
        return [
          buildTitle(`Preparing Quark ${update.version}`),
          document.createElement('progress'),
          buildText(
            'Making sure that it works on this computer.',
            'updates-panel-details',
          ),
          buildButtons(buildButton('Continue in background', close, 'primary')),
        ];

      case 'ready':
        return [
          buildTitle(`Quark ${update.version} is ready`),
          buildText(
            'Quark closes for a moment to install it, and then opens again with your windows and files.',
          ),
          buildButtons(
            buildButton('Install when I quit', close),
            buildButton('Restart and update', run('restart'), 'primary'),
          ),
        ];

      case 'current':
        return [
          buildTitle('Quark is up to date'),
          buildText(`Version ${version} is the latest one.`),
          buildButtons(buildButton('Close', close, 'primary')),
        ];

      case 'failed':
        return [
          buildTitle(
            error.action === 'download'
              ? `Quark ${update.version} couldn’t be downloaded`
              : 'Quark couldn’t check for updates',
          ),
          buildText(error.message, 'text-error'),
          buildButtons(
            update && buildButton('Open download page', run('open-page')),
            buildButton('Close', close),
            buildButton('Try again', run(error.action), 'primary'),
          ),
        ];

      default:
        return [
          buildTitle('Checking for updates…'),
          document.createElement('progress'),
          buildButtons(buildButton('Close', close)),
        ];
    }
  }
};

const toMegabytes = (bytes) => Math.round(bytes / MEGABYTE);

function buildTitle(text) {
  const title = document.createElement('h1');
  title.id = 'updates-panel-title';
  title.textContent = text;
  return title;
}

function buildText(text, className) {
  const paragraph = document.createElement('p');
  if (className) paragraph.classList.add(className);
  paragraph.textContent = text;
  return paragraph;
}

function buildNotes(text) {
  if (!text.trim()) return [];
  const notes = document.createElement('div');
  notes.classList.add('updates-panel-notes');
  notes.append(renderNotes(text));
  return [notes];
}

function buildButtons(...items) {
  const buttons = document.createElement('div');
  buttons.classList.add('updates-panel-buttons');
  buttons.append(...items.filter(Boolean));
  return buttons;
}

function buildButton(label, onClick, type) {
  const button = document.createElement('button');
  button.classList.add('btn');
  if (type) button.classList.add(`btn-${type}`);
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}
