const { CompositeDisposable, Disposable } = require('atom');

// How long the mouse has to stay on an item before its submenu is shown, so that
// it can cross other items on its way to a submenu.
const HOVER_DELAY = 120;

let current = null;

// A dropdown menu that belongs to a button, or a submenu of one.
//
// * `button` The button that opened it.
// * `items` An {Array} of
//   * `label` The text of the item.
//   * `icon` (optional) The name of an icon.
//   * `description` (optional) A second line of text.
//   * `status` (optional) Text at the end of the item.
//   * `active` (optional) Whether this is the current choice.
//   * `disabled` (optional) Whether it can't be chosen.
//   * `onSelect` Called when the item is chosen.
//   * `items` (optional) The items of a submenu, instead of `onSelect`. This can
//     also be a {Function} that returns them or a {Promise} for them.
// * `align` (optional) The side of the button to line up with, `'right'` by
//   default or `'left'`.
class Menu {
  constructor({ button, items, align = 'right', parent, parentItem }) {
    this.button = button;
    this.parent = parent;
    this.parentItem = parentItem;
    this.root = parent ? parent.root : this;
    this.align = align;
    this.previousFocus = document.activeElement;

    this.element = document.createElement('div');
    this.element.classList.add('agent-sidecar-menu');
    this.element.setAttribute('role', 'menu');
    this.element.tabIndex = -1;
    // Reaching a submenu keeps it open.
    this.element.addEventListener('mouseenter', () => {
      if (parent) clearTimeout(parent.hoverTimer);
    });
    atom.workspace.getElement().append(this.element);

    this.subscriptions = this.subscribe();
    this.setItems(items);
    (parentItem || button).setAttribute('aria-expanded', 'true');
  }

  setItems(items) {
    this.entries = items;
    this.items = items.map(item => this.buildItem(item));
    this.element.replaceChildren(...this.items);
    this.place();
  }

  buildItem(entry) {
    const { label, icon, description, status, active, disabled, items } = entry;
    const item = document.createElement('button');
    item.classList.add('agent-sidecar-menu-item');
    item.classList.toggle('active', Boolean(active));
    item.disabled = Boolean(disabled);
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
    if (items) {
      item.setAttribute('aria-haspopup', 'menu');
      item.setAttribute('aria-expanded', 'false');
      const arrow = document.createElement('span');
      arrow.classList.add('icon', 'icon-chevron-right');
      item.append(arrow);
    }

    item.addEventListener('click', () => {
      if (items) {
        this.showSubmenu(entry, item, { focus: true });
      } else {
        this.root.hide();
        entry.onSelect();
      }
    });
    item.addEventListener('mouseenter', () => {
      item.focus();
      clearTimeout(this.hoverTimer);
      this.hoverTimer = setTimeout(() => {
        if (items) {
          this.showSubmenu(entry, item);
        } else {
          this.hideSubmenu();
        }
      }, HOVER_DELAY);
    });
    return item;
  }

  showSubmenu(entry, item, { focus = false } = {}) {
    clearTimeout(this.hoverTimer);
    if (!this.submenu || this.submenu.parentItem !== item) {
      this.hideSubmenu();
      const items =
        typeof entry.items === 'function' ? entry.items() : entry.items;
      const isLoading = typeof items.then === 'function';
      const submenu = new Menu({
        button: this.button,
        parent: this,
        parentItem: item,
        items: isLoading ? [{ label: 'Loading…', disabled: true }] : items
      });
      this.submenu = submenu;
      if (isLoading) {
        items
          .catch(error => [
            { label: 'Not available', description: error.message, disabled: true }
          ])
          .then(items => {
            if (submenu.isHidden) return;
            const hadFocus = submenu.element.contains(document.activeElement);
            submenu.setItems(items);
            if (hadFocus) submenu.focus();
          });
      }
    }
    if (focus) this.submenu.focus();
  }

  hideSubmenu() {
    if (this.submenu) this.submenu.hide();
  }

  // Focus the current choice, or the first one.
  focus() {
    const active = this.items[this.entries.findIndex(({ active }) => active)];
    const first = this.items.find(item => !item.disabled);
    (active || first || this.element).focus();
  }

  place() {
    const { style } = this.element;
    const workspace = atom.workspace.getElement().getBoundingClientRect();
    if (this.parent) {
      this.placeBeside(this.parentItem, workspace);
      return;
    }

    // Below the button, or above it if there is more room.
    const button = this.button.getBoundingClientRect();
    const above = button.top - workspace.top;
    const below = workspace.bottom - button.bottom;
    if (this.element.offsetHeight > below && above > below) {
      style.bottom = `${workspace.bottom - button.top + 2}px`;
    } else {
      style.top = `${button.bottom - workspace.top}px`;
    }
    style.maxHeight = `${Math.max(above, below) - 10}px`;
    if (this.align === 'left') {
      const right = workspace.right - this.element.offsetWidth - 4;
      style.left = `${Math.min(button.left, right) - workspace.left}px`;
    } else {
      style.right = `${workspace.right - button.right}px`;
    }
  }

  // To the right of an item, or to the left of it if there is no room.
  placeBeside(item, workspace) {
    const { style } = this.element;
    const menu = this.parent.element.getBoundingClientRect();
    const { top } = item.getBoundingClientRect();
    style.maxHeight = `${workspace.height - 16}px`;

    const { offsetWidth: width, offsetHeight: height } = this.element;
    const left =
      menu.right + width + 4 <= workspace.right
        ? menu.right + 2
        : Math.max(workspace.left + 4, menu.left - width - 2);
    const lowest = workspace.bottom - height - 8;
    style.left = `${left - workspace.left}px`;
    // The padding and border of the menu make its first item line up.
    style.top = `${Math.max(8, Math.min(top - 5, lowest) - workspace.top)}px`;
  }

  contains(element) {
    return (
      this.element.contains(element) ||
      Boolean(this.submenu && this.submenu.contains(element))
    );
  }

  subscribe() {
    const handle = callback => event => {
      event.stopPropagation();
      callback();
    };
    const subscriptions = new CompositeDisposable(
      atom.commands.add(this.element, {
        'core:move-down': handle(() => this.moveFocus(1)),
        'core:move-up': handle(() => this.moveFocus(-1)),
        'core:move-right': handle(() => {
          const index = this.items.indexOf(document.activeElement);
          const entry = this.entries[index];
          if (entry && entry.items) {
            this.showSubmenu(entry, this.items[index], { focus: true });
          }
        }),
        'core:move-left': handle(() => {
          if (this.parent) this.goBack();
        }),
        'core:confirm': handle(() => {
          if (this.items.includes(document.activeElement)) {
            document.activeElement.click();
          }
        }),
        'core:cancel': handle(() => {
          if (this.parent) {
            this.goBack();
          } else {
            this.hide();
            this.previousFocus.focus();
          }
        })
      })
    );
    if (this.parent) return subscriptions;

    const hide = () => this.hide();
    const hideOnOutsideClick = event => {
      if (!this.contains(event.target) && !this.button.contains(event.target)) {
        this.hide();
      }
    };
    window.addEventListener('mousedown', hideOnOutsideClick, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    subscriptions.add(
      new Disposable(() => {
        window.removeEventListener('mousedown', hideOnOutsideClick, true);
        window.removeEventListener('resize', hide);
        window.removeEventListener('blur', hide);
      })
    );
    return subscriptions;
  }

  moveFocus(offset) {
    const items = this.items.filter(item => !item.disabled);
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement);
    items[(index + offset + items.length) % items.length].focus();
    // It belongs to the item that had the focus before.
    this.hideSubmenu();
  }

  goBack() {
    const { parentItem } = this;
    this.hide();
    parentItem.focus();
  }

  hide() {
    if (this.isHidden) return;
    this.isHidden = true;
    clearTimeout(this.hoverTimer);
    this.hideSubmenu();
    if (current === this) current = null;
    if (this.parent) this.parent.submenu = null;
    this.subscriptions.dispose();
    this.element.remove();
    (this.parentItem || this.button).setAttribute('aria-expanded', 'false');
  }
}

// Show a menu, or hide it if the button's menu is open already.
exports.toggleMenu = options => {
  const isOpen = current && current.button === options.button;
  exports.hideMenu();
  if (isOpen) return;

  current = new Menu(options);
  current.focus();
  // Show where the current choice is if that is in a submenu.
  const index = options.items.findIndex(({ active, items }) => active && items);
  if (index >= 0) {
    current.showSubmenu(options.items[index], current.items[index]);
  }
};

exports.hideMenu = () => {
  if (current) current.hide();
};
