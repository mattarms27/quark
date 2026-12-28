const { Menu } = require('electron');
const { assert } = require('chai');
const sinon = require('sinon');
const ApplicationMenu = require('../../src/main-process/application-menu');

describe('ApplicationMenu', () => {
  let menu, sendCommand, previousApplication, previousMenu;

  beforeEach(() => {
    previousApplication = global.atomApplication;
    previousMenu = Menu.getApplicationMenu();
    sendCommand = sinon.spy();
    global.atomApplication = { sendCommand };
    menu = new ApplicationMenu('1.2.3');
  });

  afterEach(() => {
    global.atomApplication = previousApplication;
    Menu.setApplicationMenu(previousMenu);
  });

  it('leaves the checkmark to the window when an item is clicked', () => {
    const window = {};
    menu.lastFocusedWindow = window;
    const update = (checked) =>
      menu.update(
        window,
        [
          {
            label: 'View',
            submenu: [
              { label: 'Wrap', type: 'checkbox', command: 'w', checked },
            ],
          },
        ],
        {},
      );
    const item = () => Menu.getApplicationMenu().items[0].submenu.items[0];

    update(false);
    item().click();
    assert.isTrue(sendCommand.calledWith('w'));
    assert.isFalse(item().checked);

    update(true);
    assert.isTrue(item().checked);
    item().click();
    assert.isTrue(item().checked);
  });
});
