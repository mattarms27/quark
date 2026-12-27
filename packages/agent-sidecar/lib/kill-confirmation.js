const { CompositeDisposable } = require('atom');

// Asks whether to end a session, on top of the tool it belongs to.
module.exports = class KillConfirmation {
  constructor({ message, onConfirm, onCancel }) {
    this.element = document.createElement('div');
    this.element.classList.add('agent-sidecar-confirmation');

    const dialog = document.createElement('div');
    dialog.classList.add('agent-sidecar-dialog');
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-labelledby', 'agent-sidecar-dialog-title');
    dialog.setAttribute('aria-describedby', 'agent-sidecar-dialog-message');

    const title = document.createElement('div');
    title.id = 'agent-sidecar-dialog-title';
    title.classList.add('agent-sidecar-dialog-title');
    title.textContent = 'Kill session?';
    const text = document.createElement('p');
    text.id = 'agent-sidecar-dialog-message';
    text.textContent = message;

    this.cancelButton = buildButton('Cancel', onCancel);
    this.killButton = buildButton('Kill Session', onConfirm);
    this.killButton.classList.add('btn-error');
    const buttons = document.createElement('div');
    buttons.classList.add('agent-sidecar-dialog-buttons');
    buttons.append(this.cancelButton, this.killButton);

    dialog.append(title, text, buttons);
    this.element.append(dialog);

    this.subscriptions = new CompositeDisposable(
      atom.commands.add(this.element, {
        'core:cancel': event => {
          event.stopPropagation();
          onCancel();
        },
        'core:confirm': event => {
          event.stopPropagation();
          if (buttons.contains(document.activeElement)) {
            document.activeElement.click();
          }
        }
      })
    );
  }

  destroy() {
    this.subscriptions.dispose();
    this.element.remove();
  }

  // Cancelling is the default, since killing can't be undone.
  focus() {
    this.cancelButton.focus();
  }
};

function buildButton(label, onClick) {
  const button = document.createElement('button');
  button.classList.add('btn');
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}
