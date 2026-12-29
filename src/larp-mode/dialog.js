// A modal panel with buttons. It can't be left with the keyboard by accident, because
// the user may still be mashing it: nothing but a button closes it, and no button has
// the focus at first.
module.exports = class Dialog {
  constructor({ title, paragraphs, content, buttons, className }) {
    this.previousFocus = document.activeElement;

    this.element = document.createElement('div');
    this.element.className = 'larp-mode-dialog';
    this.element.tabIndex = -1;
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', title);

    const heading = document.createElement('h1');
    heading.textContent = title;
    this.element.append(heading);
    for (const text of paragraphs) {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      this.element.append(paragraph);
    }
    if (content) this.element.append(content);

    const buttonRow = document.createElement('div');
    buttonRow.className = 'larp-mode-buttons';
    for (const { label, className, onClick } of buttons) {
      const button = document.createElement('button');
      button.className = `btn ${className || ''}`;
      button.textContent = label;
      button.addEventListener('click', onClick);
      buttonRow.append(button);
    }

    this.element.append(buttonRow);
    this.panel = atom.workspace.addModalPanel({
      item: this.element,
      className,
    });
    this.focus();
  }

  focus() {
    if (!this.element.contains(document.activeElement)) this.element.focus();
  }

  close() {
    this.panel.destroy();
    if (this.previousFocus) this.previousFocus.focus();
  }
};
