const { hideMenu, toggleMenu } = require('./menu');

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
    hideMenu();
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
    const activeTool = this.sidecar.getActiveTool();
    toggleMenu({
      button: this.menuButton,
      items: this.sidecar.getTools().map(tool => ({
        label: tool.name,
        icon: tool.icon,
        status: this.sidecar.hasSession(tool) ? 'Running' : null,
        active: tool === activeTool,
        onSelect: () => this.sidecar.open(tool)
      }))
    });
  }
};
