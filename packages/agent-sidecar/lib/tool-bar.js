const { CompositeDisposable, Disposable } = require('atom');

// The button that opens the menu of tools, and the one that closes the current
// tool.
module.exports = class ToolBar {
  constructor(sidecar) {
    this.sidecar = sidecar;

    this.element = document.createElement('div');
    this.element.classList.add('agent-sidecar-tool-bar');

    // An empty tab bar, so that every theme gives this the right height and
    // background.
    const background = document.createElement('ul');
    background.classList.add('list-inline', 'tab-bar');
    background.append(document.createElement('li'));

    this.menuButton = document.createElement('button');
    this.menuButton.classList.add('agent-sidecar-menu-button');
    this.menuButton.setAttribute('aria-haspopup', 'menu');
    this.menuButton.setAttribute('aria-expanded', 'false');
    this.menuButton.addEventListener('click', () => this.toggleMenu());

    this.closeButton = document.createElement('button');
    this.closeButton.classList.add('agent-sidecar-close', 'icon', 'icon-x');
    this.closeButton.addEventListener('click', () => this.sidecar.close());

    const buttons = document.createElement('div');
    buttons.classList.add('agent-sidecar-buttons');
    buttons.append(this.menuButton, this.closeButton);
    // Leave the focus where it is when a button is clicked.
    buttons.addEventListener('mousedown', event => event.preventDefault());

    this.element.append(background, buttons);
    this.update();
  }

  destroy() {
    this.hideMenu();
    this.element.remove();
  }

  update() {
    const tool = this.sidecar.getActiveTool();

    const label = document.createElement('span');
    label.classList.add('icon', `icon-${tool ? tool.icon : 'tools'}`);
    label.textContent = tool ? tool.name : 'Tools';
    const chevron = document.createElement('span');
    chevron.classList.add('icon', 'icon-chevron-down');
    this.menuButton.replaceChildren(label, chevron);

    this.closeButton.hidden = !tool;
    if (tool) {
      this.closeButton.setAttribute('aria-label', `Close ${tool.name}`);
    }
  }

  toggleMenu() {
    if (this.menu) {
      this.hideMenu();
    } else {
      this.showMenu();
    }
  }

  showMenu() {
    this.hideMenu();

    const previousFocus = document.activeElement;
    const activeTool = this.sidecar.getActiveTool();
    const items = this.sidecar.getTools().map(tool => {
      const item = document.createElement('button');
      item.classList.add('agent-sidecar-menu-item');
      item.classList.toggle('active', tool === activeTool);
      item.setAttribute('role', 'menuitem');
      const label = document.createElement('span');
      label.classList.add('icon', `icon-${tool.icon}`);
      label.textContent = tool.name;
      item.append(label);
      if (this.sidecar.hasSession(tool)) {
        const status = document.createElement('span');
        status.classList.add('agent-sidecar-running');
        status.textContent = 'Running';
        item.append(status);
      }
      item.addEventListener('click', () => {
        this.hideMenu();
        this.sidecar.open(tool);
      });
      item.addEventListener('mouseenter', () => item.focus());
      return item;
    });

    this.menu = document.createElement('div');
    this.menu.classList.add('agent-sidecar-menu');
    this.menu.setAttribute('role', 'menu');
    this.menu.tabIndex = -1;
    this.menu.append(...items);

    const workspaceElement = atom.workspace.getElement();
    const workspaceBounds = workspaceElement.getBoundingClientRect();
    const buttonBounds = this.menuButton.getBoundingClientRect();
    this.menu.style.top = `${buttonBounds.bottom - workspaceBounds.top}px`;
    this.menu.style.right = `${workspaceBounds.right - buttonBounds.right}px`;
    workspaceElement.append(this.menu);

    const moveFocus = offset => {
      const index = items.indexOf(document.activeElement);
      const next = items[(index + offset + items.length) % items.length];
      if (next) next.focus();
    };
    const hideOnOutsideClick = event => {
      if (
        !this.menu.contains(event.target) &&
        !this.menuButton.contains(event.target)
      ) {
        this.hideMenu();
      }
    };
    const hide = () => this.hideMenu();
    window.addEventListener('mousedown', hideOnOutsideClick, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);

    this.menuSubscriptions = new CompositeDisposable(
      atom.commands.add(this.menu, {
        'core:move-down': event => {
          event.stopPropagation();
          moveFocus(1);
        },
        'core:move-up': event => {
          event.stopPropagation();
          moveFocus(-1);
        },
        'core:confirm': event => {
          event.stopPropagation();
          if (items.includes(document.activeElement)) {
            document.activeElement.click();
          }
        },
        'core:cancel': event => {
          event.stopPropagation();
          this.hideMenu();
          previousFocus.focus();
        }
      }),
      new Disposable(() => {
        window.removeEventListener('mousedown', hideOnOutsideClick, true);
        window.removeEventListener('resize', hide);
        window.removeEventListener('blur', hide);
      })
    );

    this.menuButton.setAttribute('aria-expanded', 'true');
    (items[0] || this.menu).focus();
  }

  hideMenu() {
    if (!this.menu) return;
    this.menuSubscriptions.dispose();
    this.menu.remove();
    this.menu = null;
    this.menuButton.setAttribute('aria-expanded', 'false');
  }
};
