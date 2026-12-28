const { Disposable } = require('atom');
const { hideMenu, toggleMenu } = require('./menu');

const WIDTH = '--agent-sidecar-tool-bar-width';

// The button that opens the menu of tools, the one that closes the current tool,
// and the buttons of other menus.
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

    this.menuButton = buildMenuButton();
    this.menuButton.classList.add('agent-sidecar-menu-button');
    this.menuButton.addEventListener('click', () => this.toggleMenu());

    this.closeButton = document.createElement('button');
    this.closeButton.classList.add('agent-sidecar-close', 'icon', 'icon-x');
    this.closeButton.addEventListener('click', () => this.sidecar.close());

    this.buttons = document.createElement('div');
    this.buttons.classList.add('agent-sidecar-buttons');
    this.buttons.append(this.menuButton, this.closeButton);
    // Leave the focus where it is when a button is clicked.
    this.buttons.addEventListener('mousedown', (event) =>
      event.preventDefault(),
    );

    this.resizeObserver = new ResizeObserver(() =>
      requestAnimationFrame(() => this.updateWidth()),
    );
    this.resizeObserver.observe(this.menuButton);

    this.element.append(background, this.buttons);
    this.update();
  }

  destroy() {
    hideMenu();
    this.resizeObserver.disconnect();
    atom.workspace.getElement().style.removeProperty(WIDTH);
    this.element.remove();
  }

  // Add a menu to the left of the one with the tools. The README describes the
  // options.
  //
  // Returns a {Disposable} that removes the menu.
  addMenu({ id, name, icon, getItems }) {
    const button = buildMenuButton();
    button.classList.add('agent-sidecar-extra-menu-button');
    setLabel(button, name, icon);
    const toggle = () => toggleMenu({ button, items: getItems() });
    button.addEventListener('click', toggle);
    this.buttons.insertBefore(button, this.menuButton);
    this.resizeObserver.observe(button);

    const command = atom.commands.add('atom-workspace', {
      [`agent-sidecar:show-${id}`]: toggle,
    });
    return new Disposable(() => {
      command.dispose();
      if (button.getAttribute('aria-expanded') === 'true') hideMenu();
      this.resizeObserver.unobserve(button);
      button.remove();
      this.updateWidth();
    });
  }

  // Tell the stylesheet how much room the buttons need at the end of a tab bar.
  updateWidth() {
    if (!this.element.closest('atom-pane')) return;
    const { right } = this.buttons.getBoundingClientRect();
    const { left } = this.buttons.firstElementChild.getBoundingClientRect();
    if (right === left) return;
    atom.workspace
      .getElement()
      .style.setProperty(WIDTH, `${Math.ceil(right - left) + 6}px`);
  }

  update() {
    const tool = this.sidecar.getActiveTool();

    setLabel(
      this.menuButton,
      tool ? tool.name : 'Tools',
      tool ? tool.icon : 'tools',
    );

    this.closeButton.hidden = !tool;
    if (tool) {
      this.closeButton.setAttribute('aria-label', `Close ${tool.name}`);
    }
  }

  toggleMenu() {
    const activeTool = this.sidecar.getActiveTool();
    toggleMenu({
      button: this.menuButton,
      items: this.sidecar.getTools().map((tool) => ({
        label: tool.name,
        icon: tool.icon,
        status: this.sidecar.hasSession(tool) ? 'Running' : null,
        active: tool === activeTool,
        onSelect: () => this.sidecar.open(tool),
      })),
    });
  }
};

function buildMenuButton() {
  const button = document.createElement('button');
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  return button;
}

function setLabel(button, name, icon) {
  const label = document.createElement('span');
  label.classList.add('agent-sidecar-button-label', 'icon', `icon-${icon}`);
  label.textContent = name;
  const chevron = document.createElement('span');
  chevron.classList.add('icon', 'icon-chevron-down');
  button.replaceChildren(label, chevron);
}
