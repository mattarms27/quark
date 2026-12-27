const { CompositeDisposable, Disposable } = require('atom');

let current = null;

// A dropdown menu that belongs to a button.
//
// * `button` The button that opened it.
// * `items` An {Array} of
//   * `label` The text of the item.
//   * `icon` (optional) The name of an icon.
//   * `description` (optional) A second line of text.
//   * `status` (optional) Text at the end of the item.
//   * `active` (optional) Whether this is the current choice.
//   * `onSelect` Called when the item is chosen.
// * `align` (optional) The side of the button to line up with, `'right'` by
//   default or `'left'`.
class Menu {
  constructor({ button, items, align = 'right' }) {
    this.button = button;
    this.previousFocus = document.activeElement;
    this.items = items.map(item => this.buildItem(item));

    this.element = document.createElement('div');
    this.element.classList.add('agent-sidecar-menu');
    this.element.setAttribute('role', 'menu');
    this.element.tabIndex = -1;
    this.element.append(...this.items);
    atom.workspace.getElement().append(this.element);
    this.place(align);
    this.subscribe();

    button.setAttribute('aria-expanded', 'true');
    const active = items.findIndex(item => item.active);
    (this.items[active] || this.items[0] || this.element).focus();
  }

  buildItem({ label, icon, description, status, active, onSelect }) {
    const item = document.createElement('button');
    item.classList.add('agent-sidecar-menu-item');
    item.classList.toggle('active', Boolean(active));
    item.setAttribute('role', 'menuitem');

    const text = document.createElement('span');
    const name = document.createElement('span');
    name.textContent = label;
    if (icon) name.classList.add('icon', `icon-${icon}`);
    text.append(name);
    if (description) {
      const details = document.createElement('span');
      details.classList.add('agent-sidecar-menu-description');
      details.textContent = description;
      text.append(details);
    }
    item.append(text);

    if (status) {
      const element = document.createElement('span');
      element.classList.add('agent-sidecar-running');
      element.textContent = status;
      item.append(element);
    }

    item.addEventListener('click', () => {
      this.hide();
      onSelect();
    });
    item.addEventListener('mouseenter', () => item.focus());
    return item;
  }

  // Below the button, or above it if there is more room.
  place(align) {
    const { style } = this.element;
    const workspace = atom.workspace.getElement().getBoundingClientRect();
    const button = this.button.getBoundingClientRect();
    const above = button.top - workspace.top;
    const below = workspace.bottom - button.bottom;
    if (this.element.offsetHeight > below && above > below) {
      style.bottom = `${workspace.bottom - button.top + 2}px`;
    } else {
      style.top = `${button.bottom - workspace.top}px`;
    }
    style.maxHeight = `${Math.max(above, below) - 10}px`;
    if (align === 'left') {
      const right = workspace.right - this.element.offsetWidth - 4;
      style.left = `${Math.min(button.left, right) - workspace.left}px`;
    } else {
      style.right = `${workspace.right - button.right}px`;
    }
  }

  subscribe() {
    const hide = () => this.hide();
    const hideOnOutsideClick = event => {
      if (
        !this.element.contains(event.target) &&
        !this.button.contains(event.target)
      ) {
        this.hide();
      }
    };
    window.addEventListener('mousedown', hideOnOutsideClick, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);

    const handle = callback => event => {
      event.stopPropagation();
      callback();
    };
    this.subscriptions = new CompositeDisposable(
      atom.commands.add(this.element, {
        'core:move-down': handle(() => this.moveFocus(1)),
        'core:move-up': handle(() => this.moveFocus(-1)),
        'core:confirm': handle(() => {
          if (this.items.includes(document.activeElement)) {
            document.activeElement.click();
          }
        }),
        'core:cancel': handle(() => {
          this.hide();
          this.previousFocus.focus();
        })
      }),
      new Disposable(() => {
        window.removeEventListener('mousedown', hideOnOutsideClick, true);
        window.removeEventListener('resize', hide);
        window.removeEventListener('blur', hide);
      })
    );
  }

  moveFocus(offset) {
    const index = this.items.indexOf(document.activeElement);
    const { length } = this.items;
    const next = this.items[(index + offset + length) % length];
    if (next) next.focus();
  }

  hide() {
    if (current === this) current = null;
    this.subscriptions.dispose();
    this.element.remove();
    this.button.setAttribute('aria-expanded', 'false');
  }
}

// Show a menu, or hide it if the button's menu is open already.
exports.toggleMenu = options => {
  const isOpen = current && current.button === options.button;
  exports.hideMenu();
  if (!isOpen) current = new Menu(options);
};

exports.hideMenu = () => {
  if (current) current.hide();
};
