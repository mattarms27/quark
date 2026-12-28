const fs = require('fs');
const os = require('os');
const path = require('path');

describe('Agent sidecar shortcuts', () => {
  let workspaceElement, directory, mainModule, terminal;

  const find = (selector) => workspaceElement.querySelector(selector);
  const findAll = (selector) => [
    ...workspaceElement.querySelectorAll(selector),
  ];
  const menuButton = () => find('.agent-sidecar-extra-menu-button');
  const items = () => findAll('.agent-sidecar-menu-item');
  const lines = (item) =>
    [...item.firstElementChild.children].map((line) => line.textContent);
  const openMenu = () => {
    menuButton().click();
    return items().map(lines);
  };
  const dialog = () => find('.agent-sidecar-shortcut-dialog');
  const editors = () =>
    [...dialog().querySelectorAll('atom-text-editor')].map((element) =>
      element.getModel(),
    );
  const fill = (name, command) => {
    editors()[0].setText(name);
    editors()[1].setText(command);
  };
  const button = (label) =>
    [...dialog().querySelectorAll('button')].find(
      (button) => button.textContent === label,
    );
  const file = () => path.join(directory, '.quark', 'shortcuts.json');
  const read = () => JSON.parse(fs.readFileSync(file(), 'utf8'));
  const write = (content) => {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(
      file(),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  };
  // Specs replace the timers, but not this.
  const until = async (condition) => {
    for (let frames = 0; !condition(); frames++) {
      if (frames > 300) throw new Error('This took too long');
      await new Promise(requestAnimationFrame);
    }
  };
  const DEV = { name: 'Dev server', command: 'pnpm dev' };
  const CLEAN = { name: 'Clear cache', command: 'rm -rf .next' };

  beforeEach(async () => {
    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'shortcuts-')),
    );
    atom.project.setPaths([directory]);
    workspaceElement = atom.workspace.getElement();
    jasmine.attachToDOM(workspaceElement);

    await atom.packages.activatePackage('agent-sidecar');
    ({ mainModule } = await atom.packages.activatePackage(
      'agent-sidecar-shortcuts',
    ));
    terminal = {
      run: jasmine.createSpy('run').andReturn(Promise.resolve(true)),
    };
    mainModule.consumeTerminal(terminal);
  });

  afterEach(async () => {
    await atom.packages.deactivatePackage('agent-sidecar-shortcuts');
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('has a menu that only offers to add a shortcut at first', () => {
    expect(menuButton().textContent).toBe('Shortcuts');
    expect(openMenu()).toEqual([['Add command shortcut']]);
    expect(fs.existsSync(file())).toBe(false);
  });

  it('adds a shortcut to the project', () => {
    openMenu();
    items()[0].click();
    expect(dialog().contains(document.activeElement)).toBe(true);
    fill(' Dev server ', 'pnpm dev ');
    button('Add').click();

    expect(dialog()).not.toExist();
    expect(read()).toEqual({ shortcuts: [DEV] });
    expect(openMenu()).toEqual([
      ['Dev server', 'pnpm dev'],
      ['Add command shortcut'],
    ]);
  });

  it('adds it after the others when enter is pressed', () => {
    write({ shortcuts: [DEV] });
    atom.commands.dispatch(workspaceElement, 'agent-sidecar-shortcuts:add');
    fill('Clear cache', 'rm -rf\n.next');
    atom.commands.dispatch(document.activeElement, 'core:confirm');
    expect(read()).toEqual({ shortcuts: [DEV, CLEAN] });
  });

  it('asks for what is missing', () => {
    atom.commands.dispatch(workspaceElement, 'agent-sidecar-shortcuts:add');
    fill('Dev server', ' ');
    button('Add').click();
    expect(dialog().textContent).toContain('needs a command');
    expect(editors()[1].getElement().contains(document.activeElement)).toBe(
      true,
    );
    fill('', 'pnpm dev');
    button('Add').click();
    expect(dialog().textContent).toContain('needs a name');
    expect(fs.existsSync(file())).toBe(false);
  });

  it('moves between the fields and the buttons with tab', () => {
    const press = (key) => {
      document.activeElement.dispatchEvent(
        atom.keymaps.constructor.buildKeydownEvent(key.split('-').pop(), {
          shift: key.startsWith('shift-'),
          target: document.activeElement,
        }),
      );
      const focused = document.activeElement;
      const editor = focused.closest('atom-text-editor');
      return editor
        ? editors().indexOf(editor.getModel())
        : focused.textContent;
    };
    atom.commands.dispatch(workspaceElement, 'agent-sidecar-shortcuts:add');
    expect(press('tab')).toBe(1);
    expect(press('tab')).toBe('Cancel');
    expect(press('tab')).toBe('Add');
    expect(press('tab')).toBe(0);
    expect(press('shift-tab')).toBe('Add');
  });

  it('adds nothing when it is cancelled', () => {
    atom.commands.dispatch(workspaceElement, 'agent-sidecar-shortcuts:add');
    fill('Dev server', 'pnpm dev');
    atom.commands.dispatch(document.activeElement, 'core:cancel');
    expect(dialog()).not.toExist();
    expect(fs.existsSync(file())).toBe(false);
  });

  it('runs a shortcut in the project folder', () => {
    write({ shortcuts: [DEV, CLEAN] });
    openMenu();
    items()[1].click();
    expect(terminal.run).toHaveBeenCalledWith({
      command: 'rm -rf .next',
      cwd: directory,
    });
  });

  it('says so when a shortcut can not be run', async () => {
    write({ shortcuts: [DEV] });
    terminal.run.andReturn(Promise.reject(new Error('Too busy.')));
    openMenu();
    items()[0].click();
    await Promise.resolve().then(() => {});
    await new Promise((resolve) => setImmediate(resolve));
    const [notification] = atom.notifications.getNotifications();
    expect(notification.getMessage()).toContain('Dev server');
    expect(notification.getDetail()).toBe('Too busy.');
  });

  describe('editing', () => {
    const edit = (index) => {
      openMenu();
      findAll('.agent-sidecar-menu-action')[index].click();
    };

    beforeEach(() =>
      write({ note: 'Hi', shortcuts: [DEV, { ...CLEAN, color: 'red' }] }),
    );

    it('changes the name and the command, and nothing else', () => {
      edit(1);
      expect(editors().map((editor) => editor.getText())).toEqual([
        'Clear cache',
        'rm -rf .next',
      ]);
      fill('Clear all', 'rm -rf .next dist');
      button('Save').click();
      expect(read()).toEqual({
        note: 'Hi',
        shortcuts: [
          DEV,
          { name: 'Clear all', command: 'rm -rf .next dist', color: 'red' },
        ],
      });
      expect(terminal.run).not.toHaveBeenCalled();
    });

    it('can delete the shortcut', () => {
      edit(0);
      button('Delete').click();
      expect(dialog()).not.toExist();
      expect(read().shortcuts.map(({ name }) => name)).toEqual(['Clear cache']);
    });

    it('does not touch another shortcut if the file has changed', () => {
      edit(0);
      write({ shortcuts: [CLEAN] });
      fill('Other', 'other');
      button('Save').click();
      expect(dialog().textContent).toContain('in the meantime');
      expect(read()).toEqual({ shortcuts: [CLEAN] });
    });
  });

  describe('a file with a mistake', () => {
    it('is not used or overwritten, and can be opened', async () => {
      for (const content of [
        '{ "shortcuts": [',
        '[]',
        '{ "shortcuts": [{ "name": "Dev" }] }',
        '{ "shortcuts": [{ "name": "Dev", "command": "ls\\nrm -rf /" }] }',
      ]) {
        write(content);
        const menu = openMenu();
        expect(menu.length).toBe(1);
        expect(menu[0][0]).toBe('Fix .quark/shortcuts.json');
        expect(menu[0][1]).toBeTruthy();
        menuButton().click();
      }

      atom.commands.dispatch(workspaceElement, 'agent-sidecar-shortcuts:add');
      fill('Dev server', 'pnpm dev');
      button('Add').click();
      expect(dialog().textContent).toContain('line break');
      expect(fs.readFileSync(file(), 'utf8')).toContain('rm -rf /');
      button('Cancel').click();

      openMenu();
      items()[0].click();
      await until(() => atom.workspace.getActiveTextEditor());
      expect(atom.workspace.getActiveTextEditor().getPath()).toBe(file());
    });
  });

  it('says that a project is needed if there is none', () => {
    atom.project.setPaths([]);
    expect(openMenu()[0][0]).toBe('No project');
    expect(items().length).toBe(1);
    expect(items()[0].disabled).toBe(true);
  });

  it('shows the shortcuts of the project of the current file', async () => {
    write({ shortcuts: [DEV] });
    const other = path.join(directory, 'other');
    fs.mkdirSync(other);
    atom.project.setPaths([directory, other]);
    expect(openMenu()[1]).toEqual([
      'Add command shortcut',
      `To ${path.basename(directory)}`,
    ]);
    menuButton().click();

    atom.project.setPaths([other, directory]);
    expect(openMenu()).toEqual([['Add command shortcut', 'To other']]);
    menuButton().click();
  });

  it('removes everything when it is disabled', async () => {
    atom.commands.dispatch(workspaceElement, 'agent-sidecar-shortcuts:add');
    await atom.packages.deactivatePackage('agent-sidecar-shortcuts');
    expect(menuButton()).not.toExist();
    expect(dialog()).not.toExist();
  });
});
