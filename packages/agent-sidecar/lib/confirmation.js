const { CompositeDisposable } = require('atom');

// Asks whether to do something that can't be undone, on top of a tool.
//
// * `title` and `message` The question and what one should know about it.
// * `confirmLabel` The text of the button to go ahead.
// * `cancelLabel` (optional) The text of the other button.
module.exports = class Confirmation {
  constructor({
    title: question,
    message,
    confirmLabel,
    cancelLabel = 'Cancel',
    onConfirm,
    onCancel,
  }) {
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
    title.textContent = question;
    const text = document.createElement('p');
    text.id = 'agent-sidecar-dialog-message';
    text.textContent = message;

    this.cancelButton = buildButton(cancelLabel, onCancel);
    const confirmButton = buildButton(confirmLabel, onConfirm);
    confirmButton.classList.add('btn-error');
    const buttons = document.createElement('div');
    buttons.classList.add('agent-sidecar-dialog-buttons');
    buttons.append(this.cancelButton, confirmButton);

    dialog.append(title, text, buttons);
    this.element.append(dialog);

    this.subscriptions = new CompositeDisposable(
      atom.commands.add(this.element, {
        'core:cancel': (event) => {
          event.stopPropagation();
          onCancel();
        },
      }),
    );
  }

  destroy() {
    this.subscriptions.dispose();
    this.element.remove();
  }

  // Cancelling is the default, since the other one can't be undone.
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
