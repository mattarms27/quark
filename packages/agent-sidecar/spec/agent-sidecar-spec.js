describe('Agent sidecar', () => {
  let workspaceElement, mainModule, sidecar, views;

  const find = (selector) => workspaceElement.querySelector(selector);
  const toolBar = () => find('.agent-sidecar-tool-bar');
  const menuButton = () => find('.agent-sidecar-menu-button');
  const closeButton = () => find('.agent-sidecar-close');
  const menuItems = () => [
    ...workspaceElement.querySelectorAll('.agent-sidecar-menu-item'),
  ];
  const confirmation = () => find('.agent-sidecar-confirmation');
  const confirmationButton = (label) =>
    [...confirmation().querySelectorAll('button')].find(
      (button) => button.textContent === label,
    );
  const isOpen = () => find('.agent-sidecar').offsetWidth > 0;
  const paneElementWithToolBar = () => toolBar().closest('atom-pane');

  // Specs replace the timers, but not this.
  const until = async (condition) => {
    for (let frames = 0; !condition(); frames++) {
      if (frames > 300) throw new Error('This took too long');
      await new Promise(requestAnimationFrame);
    }
  };
  const buildTool = (id, name) => ({
    id,
    name,
    icon: 'terminal',
    createView: ({ endSession }) => {
      const element = document.createElement('input');
      const view = {
        element,
        endSession,
        focus: () => element.focus(),
        destroy: jasmine.createSpy('destroy'),
      };
      views.push(view);
      return view;
    },
  });
  const openFromMenu = (index) => {
    menuButton().click();
    menuItems()[index].click();
  };

  beforeEach(async () => {
    views = [];
    workspaceElement = atom.workspace.getElement();
    jasmine.attachToDOM(workspaceElement);
    await atom.packages.activatePackage('tabs');
    ({ mainModule } = await atom.packages.activatePackage('agent-sidecar'));
    sidecar = mainModule.provideSidecar();
    sidecar.addTool(buildTool('one', 'Tool one'));
    sidecar.addTool(buildTool('two', 'Tool two'));
  });

  describe('the menu', () => {
    it('is opened from a button in the editor and lists the tools', () => {
      expect(menuButton().textContent).toBe('Tools');
      expect(menuButton().querySelector('.icon-tools')).toExist();
      expect(menuButton().querySelector('.icon-chevron-down')).toExist();
      expect(closeButton().hidden).toBe(true);
      expect(isOpen()).toBe(false);

      menuButton().click();
      expect(menuItems().map((item) => item.textContent)).toEqual([
        'Tool one',
        'Tool two',
      ]);

      menuButton().click();
      expect(find('.agent-sidecar-menu')).not.toExist();
    });

    it('can be used with the keyboard', () => {
      atom.commands.dispatch(workspaceElement, 'agent-sidecar:show-tools');
      expect(document.activeElement).toBe(menuItems()[0]);
      atom.commands.dispatch(document.activeElement, 'core:move-down');
      expect(document.activeElement).toBe(menuItems()[1]);
      atom.commands.dispatch(document.activeElement, 'core:move-down');
      expect(document.activeElement).toBe(menuItems()[0]);
      atom.commands.dispatch(document.activeElement, 'core:move-up');
      atom.commands.dispatch(document.activeElement, 'core:confirm');

      expect(menuButton().textContent).toBe('Tool two');
      expect(document.activeElement).toBe(views[0].element);
    });

    it('closes on escape and when something else is clicked', () => {
      menuButton().click();
      atom.commands.dispatch(document.activeElement, 'core:cancel');
      expect(find('.agent-sidecar-menu')).not.toExist();

      menuButton().click();
      workspaceElement.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true }),
      );
      expect(find('.agent-sidecar-menu')).not.toExist();
    });
  });

  describe('a menu with submenus', () => {
    const menus = () => [
      ...workspaceElement.querySelectorAll('.agent-sidecar-menu'),
    ];
    const labels = (menu) => [...menu.children].map((item) => item.textContent);
    const run = (command) =>
      atom.commands.dispatch(document.activeElement, command);
    let chosen, resolve;

    beforeEach(() => {
      chosen = [];
      const item = (label, active) => ({
        label,
        active,
        onSelect: () => chosen.push(label),
      });
      sidecar.toggleMenu({
        button: menuButton(),
        items: [
          { label: 'Fruit', items: [item('Apple'), item('Pear')] },
          {
            label: 'Vegetables',
            active: true,
            items: () => [item('Leek'), item('Kale', true)],
          },
          {
            label: 'Later',
            items: () =>
              new Promise((resolvePromise) => {
                resolve = () => resolvePromise([item('Late')]);
              }),
          },
          item('Nothing'),
        ],
      });
    });

    it('shows the submenu with the current choice', () => {
      expect(menus().map(labels)).toEqual([
        ['Fruit', 'Vegetables', 'Later', 'Nothing'],
        ['Leek', 'Kale'],
      ]);
      expect(document.activeElement.textContent).toBe('Vegetables');
    });

    it('can be used with the keyboard', () => {
      run('core:move-right');
      expect(document.activeElement.textContent).toBe('Kale');
      run('core:move-left');
      expect(document.activeElement.textContent).toBe('Vegetables');
      expect(menus().length).toBe(1);

      run('core:move-up');
      run('core:confirm');
      expect(labels(menus()[1])).toEqual(['Apple', 'Pear']);
      run('core:move-down');
      run('core:confirm');
      expect(chosen).toEqual(['Pear']);
      expect(menus().length).toBe(0);
    });

    it('closes one menu after the other on escape', () => {
      run('core:move-right');
      run('core:cancel');
      expect(menus().length).toBe(1);
      run('core:cancel');
      expect(menus().length).toBe(0);
    });

    it('shows a submenu when the mouse stays on its item', () => {
      menus()[0].children[0].dispatchEvent(new MouseEvent('mouseenter'));
      expect(labels(menus()[1])).toEqual(['Leek', 'Kale']);
      advanceClock(200);
      expect(labels(menus()[1])).toEqual(['Apple', 'Pear']);
      menus()[0].children[3].dispatchEvent(new MouseEvent('mouseenter'));
      advanceClock(200);
      expect(menus().length).toBe(1);
    });

    it('stays open while something in a submenu is clicked', () => {
      const [, submenu] = menus();
      submenu.children[0].dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true }),
      );
      expect(menus().length).toBe(2);
      submenu.children[0].click();
      expect(chosen).toEqual(['Leek']);
    });

    it('waits for items that are not known yet', async () => {
      menus()[0].children[2].click();
      expect(labels(menus()[1])).toEqual(['Loading…']);
      resolve();
      for (let i = 0; i < 5; i++) await Promise.resolve();
      expect(labels(menus()[1])).toEqual(['Late']);
      expect(document.activeElement.textContent).toBe('Late');
    });
  });

  describe('another menu', () => {
    const extraButton = () => find('.agent-sidecar-extra-menu-button');
    const run = (command) =>
      atom.commands.dispatch(document.activeElement, command);
    let chosen, menu;

    beforeEach(() => {
      chosen = [];
      menu = sidecar.addMenu({
        id: 'fruit',
        name: 'Fruit',
        icon: 'zap',
        getItems: () => [
          {
            label: 'Apple',
            description: 'Red',
            truncate: true,
            onSelect: () => chosen.push('Apple'),
            action: {
              icon: 'pencil',
              label: 'Edit Apple',
              onSelect: () => chosen.push('Edit Apple'),
            },
          },
          { label: 'Add', footer: true, onSelect: () => chosen.push('Add') },
        ],
      });
    });

    it('has a button to the left of the one with the tools', () => {
      expect(extraButton().textContent).toBe('Fruit');
      expect(extraButton().nextElementSibling).toBe(menuButton());
      extraButton().click();
      expect(menuItems().map((item) => item.textContent)).toEqual([
        'AppleRed',
        'Add',
      ]);
      expect(menuItems()[0].title).toBe('Apple\nRed');
      menuItems()[0].click();
      expect(chosen).toEqual(['Apple']);
      expect(find('.agent-sidecar-menu')).not.toExist();
    });

    it('stays there while a tool is open', () => {
      openFromMenu(0);
      expect(menuButton().textContent).toBe('Tool one');
      expect(extraButton().nextElementSibling).toBe(menuButton());
    });

    it('replaces the menu with the tools', () => {
      menuButton().click();
      extraButton().click();
      expect(
        workspaceElement.querySelectorAll('.agent-sidecar-menu').length,
      ).toBe(1);
      expect(menuItems().length).toBe(2);
      expect(menuItems()[1].textContent).toBe('Add');
    });

    it('can have another action for an item', () => {
      extraButton().click();
      const action = find('.agent-sidecar-menu-action');
      expect(action.title).toBe('Edit Apple');
      action.click();
      expect(chosen).toEqual(['Edit Apple']);
      expect(find('.agent-sidecar-menu')).not.toExist();
    });

    it('can be used with the keyboard', () => {
      atom.commands.dispatch(workspaceElement, 'agent-sidecar:show-fruit');
      expect(document.activeElement).toBe(menuItems()[0]);
      run('core:move-right');
      expect(document.activeElement.title).toBe('Edit Apple');
      run('core:move-left');
      expect(document.activeElement).toBe(menuItems()[0]);
      run('core:move-right');
      run('core:move-down');
      expect(document.activeElement).toBe(menuItems()[1]);
      run('core:move-up');
      run('core:move-right');
      run('core:confirm');
      expect(chosen).toEqual(['Edit Apple']);
    });

    it('gets the room it needs in the tab bar', async () => {
      const room = () =>
        parseFloat(
          workspaceElement.style.getPropertyValue(
            '--agent-sidecar-tool-bar-width',
          ),
        );
      const needed = () => {
        const { right } = toolBar().getBoundingClientRect();
        return right - extraButton().getBoundingClientRect().left;
      };
      await until(() => room() >= needed() && room() < needed() + 10);
      const before = room();
      menu.dispose();
      expect(room()).toBeLessThan(before);
    });

    it('can be removed', () => {
      extraButton().click();
      menu.dispose();
      expect(extraButton()).not.toExist();
      expect(find('.agent-sidecar-menu')).not.toExist();
    });
  });

  describe('asking something', () => {
    let answers;
    const ask = () =>
      sidecar.confirm({
        title: 'Sure?',
        message: 'Really?',
        confirmLabel: 'Yes',
        onConfirm: () => answers.push('yes'),
        onCancel: () => answers.push('no'),
      });

    beforeEach(() => {
      answers = [];
    });

    it('calls back once with the answer', () => {
      openFromMenu(0);
      ask();
      confirmationButton('Yes').click();
      expect(answers).toEqual(['yes']);
      ask();
      confirmationButton('Cancel').click();
      expect(answers).toEqual(['yes', 'no']);
    });

    it('counts as cancelled when the tool is closed, or none is open', () => {
      openFromMenu(0);
      ask();
      closeButton().click();
      expect(answers).toEqual(['no']);
      ask();
      expect(answers).toEqual(['no', 'no']);
    });
  });

  it('lets the package of a tool open it', () => {
    const tool = sidecar.addTool(buildTool('three', 'Tool three'));
    tool.open();
    expect(menuButton().textContent).toBe('Tool three');
  });

  describe('opening and closing a tool', () => {
    it('shows the name of the tool and a close button', () => {
      openFromMenu(0);
      expect(isOpen()).toBe(true);
      expect(menuButton().textContent).toBe('Tool one');
      expect(closeButton().hidden).toBe(false);
      expect(toolBar().closest('.agent-sidecar')).toExist();
      expect(document.activeElement).toBe(views[0].element);

      closeButton().click();
      expect(isOpen()).toBe(false);
      expect(menuButton().textContent).toBe('Tools');
      expect(closeButton().hidden).toBe(true);
      expect(paneElementWithToolBar()).toExist();
    });

    it('keeps the session when a tool is closed', () => {
      openFromMenu(0);
      closeButton().click();
      expect(views[0].destroy).not.toHaveBeenCalled();

      menuButton().click();
      expect(menuItems()[0].textContent).toContain('Running');
      expect(menuItems()[1].textContent).not.toContain('Running');
      menuItems()[0].click();
      expect(views.length).toBe(1);
      expect(document.activeElement).toBe(views[0].element);
    });

    it('shows one tool at a time', () => {
      openFromMenu(0);
      openFromMenu(1);
      expect(menuButton().textContent).toBe('Tool two');
      expect(views[0].element.hidden).toBe(true);
      expect(views[1].element.hidden).toBe(false);
      expect(views[0].destroy).not.toHaveBeenCalled();
    });

    it('can be done with commands', async () => {
      const editor = await atom.workspace.open();
      atom.commands.dispatch(workspaceElement, 'agent-sidecar:open-two');
      expect(menuButton().textContent).toBe('Tool two');

      atom.commands.dispatch(document.activeElement, 'core:close');
      expect(isOpen()).toBe(false);
      expect(atom.workspace.getActiveTextEditor()).toBe(editor);
      expect(editor.getElement()).toHaveFocus();
    });
  });

  describe('ending a session', () => {
    it('is offered in the context menu of the close button', () => {
      openFromMenu(0);
      const labels = atom.contextMenu
        .templateForElement(closeButton())
        .map(({ label }) => label);
      expect(labels[0]).toBe('Kill Session');
      expect(labels).not.toContain('Close Tab');
    });

    describe('with the command', () => {
      const kill = () =>
        atom.commands.dispatch(closeButton(), 'agent-sidecar:kill-session');

      it('asks for confirmation first', () => {
        openFromMenu(0);
        kill();
        expect(views[0].destroy).not.toHaveBeenCalled();
        expect(confirmation().closest('.agent-sidecar-viewport')).toExist();
        expect(confirmation().textContent).toContain(
          'Tool one will be closed.',
        );
        expect(views[0].element.inert).toBe(true);

        confirmationButton('Kill Session').click();
        expect(confirmation()).not.toExist();
        expect(views[0].destroy).toHaveBeenCalled();
        expect(isOpen()).toBe(false);

        openFromMenu(0);
        expect(views.length).toBe(2);
      });

      it('shows the warning of the tool', () => {
        const tool = buildTool('three', 'Tool three');
        sidecar.addTool({ ...tool, killWarning: 'Work will be lost.' });
        openFromMenu(2);
        kill();
        expect(confirmation().textContent).toContain('Work will be lost.');
      });

      it('goes back to the tool when it is cancelled', () => {
        openFromMenu(0);
        kill();
        expect(document.activeElement).toBe(confirmationButton('Cancel'));
        confirmationButton('Cancel').click();
        expect(confirmation()).not.toExist();
        expect(document.activeElement).toBe(views[0].element);

        kill();
        atom.commands.dispatch(document.activeElement, 'core:cancel');
        expect(confirmation()).not.toExist();
        expect(document.activeElement).toBe(views[0].element);
        expect(views[0].destroy).not.toHaveBeenCalled();
      });

      it('is cancelled by pressing escape', () => {
        openFromMenu(0);
        kill();
        atom.keymaps.handleKeyboardEvent(
          atom.keymaps.constructor.buildKeydownEvent('escape', {
            target: document.activeElement,
          }),
        );
        expect(confirmation()).not.toExist();
        expect(views[0].destroy).not.toHaveBeenCalled();
      });

      it('asks only once', () => {
        openFromMenu(0);
        kill();
        kill();
        expect(
          workspaceElement.querySelectorAll('.agent-sidecar-confirmation')
            .length,
        ).toBe(1);
      });

      it('stops asking when the tool is closed, replaced or ends', () => {
        openFromMenu(0);
        kill();
        closeButton().click();
        openFromMenu(0);
        expect(confirmation()).not.toExist();
        expect(views[0].element.inert).toBe(false);

        kill();
        openFromMenu(1);
        expect(confirmation()).not.toExist();

        kill();
        views[1].endSession();
        expect(confirmation()).not.toExist();
        expect(views[0].destroy).not.toHaveBeenCalled();
      });

      it('does nothing when no tool is open', () => {
        kill();
        expect(confirmation()).not.toExist();
      });
    });

    it('happens when the tool says so', () => {
      openFromMenu(0);
      openFromMenu(1);
      views[0].endSession();
      expect(views[0].destroy).toHaveBeenCalled();
      expect(menuButton().textContent).toBe('Tool two');

      views[1].endSession();
      expect(isOpen()).toBe(false);
    });

    it('does not affect a newer session of the same tool', () => {
      openFromMenu(0);
      views[0].endSession();
      openFromMenu(0);
      views[0].endSession();
      expect(views[1].destroy).not.toHaveBeenCalled();
      expect(isOpen()).toBe(true);
    });

    it('happens when the tool is removed', () => {
      const disposable = sidecar.addTool(buildTool('three', 'Tool three'));
      openFromMenu(2);
      disposable.dispose();
      expect(views[0].destroy).toHaveBeenCalled();
      expect(isOpen()).toBe(false);
      menuButton().click();
      expect(menuItems().length).toBe(2);
    });
  });

  it('refuses two tools with the same id', () => {
    expect(() => sidecar.addTool(buildTool('one', 'Other'))).toThrow();
  });

  it('keeps the button in the top right pane', async () => {
    const center = atom.workspace.getCenter();
    const left = center.getActivePane();
    expect(paneElementWithToolBar()).toBe(left.getElement());

    const right = left.splitRight();
    await Promise.resolve();
    expect(paneElementWithToolBar()).toBe(right.getElement());

    right.splitDown();
    await Promise.resolve();
    expect(paneElementWithToolBar()).toBe(right.getElement());

    const top = right.splitUp();
    await Promise.resolve();
    expect(paneElementWithToolBar()).toBe(top.getElement());

    top.destroy();
    await Promise.resolve();
    expect(paneElementWithToolBar()).toBe(right.getElement());
  });

  it('can be resized', () => {
    openFromMenu(0);
    const element = find('.agent-sidecar');
    mainModule.sidecar.setWidth(300);
    expect(element.offsetWidth).toBe(300);
    mainModule.sidecar.setWidth(10);
    expect(element.offsetWidth).toBe(240);
  });

  it('restores the open tool and the width', async () => {
    openFromMenu(1);
    mainModule.sidecar.setWidth(300);

    await atom.packages.deactivatePackage('agent-sidecar');
    expect(views[0].destroy).toHaveBeenCalled();
    expect(find('.agent-sidecar')).not.toExist();
    expect(toolBar()).not.toExist();

    ({ mainModule } = await atom.packages.activatePackage('agent-sidecar'));
    expect(isOpen()).toBe(false);
    sidecar = mainModule.provideSidecar();
    sidecar.addTool(buildTool('one', 'Tool one'));
    expect(isOpen()).toBe(false);
    sidecar.addTool(buildTool('two', 'Tool two'));
    expect(menuButton().textContent).toBe('Tool two');
    expect(find('.agent-sidecar').offsetWidth).toBe(300);
  });
});
