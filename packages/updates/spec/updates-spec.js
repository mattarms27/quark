const { ipcRenderer } = require('electron');

describe('Updates', () => {
  let workspaceElement, actions;

  const update = {
    version: '2.1.0',
    notes: '## New\n\n- **Faster**',
    download: { size: 200 * 1000 * 1000 },
  };
  const receive = (channel, ...args) => ipcRenderer.emit(channel, {}, ...args);
  const setState = (state) =>
    receive('updates:state', { version: '2.0.0', ...state });
  const show = (state) => {
    setState(state);
    receive('updates:show');
  };

  const panel = () => workspaceElement.querySelector('.updates-panel');
  const title = () => panel().querySelector('h1').textContent;
  const labels = () =>
    [...panel().querySelectorAll('button')].map((button) => button.textContent);
  const click = (label) =>
    [...panel().querySelectorAll('button')]
      .find((button) => button.textContent === label)
      .click();
  const notifications = () => atom.notifications.getNotifications();

  beforeEach(() => {
    actions = [];
    workspaceElement = atom.views.getView(atom.workspace);
    jasmine.attachToDOM(workspaceElement);
    const { send } = ipcRenderer;
    spyOn(ipcRenderer, 'send').andCallFake((channel, ...args) => {
      if (channel === 'updates:action') actions.push(...args);
      else if (channel === 'updates:connect') actions.push('connect');
      else send.call(ipcRenderer, channel, ...args);
    });
    waitsForPromise(() => atom.packages.activatePackage('updates'));
    runs(() => {
      expect(actions).toEqual(['connect']);
      actions = [];
    });
  });

  it('shows nothing until it is asked to', () => {
    setState({ status: 'available', update });
    expect(panel()).toBeNull();
  });

  it('tells about an update and starts it', () => {
    show({ status: 'available', update });
    expect(title()).toBe('Quark 2.1.0 is available');
    expect(panel().querySelector('.updates-panel-notes strong')).toHaveText(
      'Faster',
    );
    expect(labels()).toEqual(['Skip this version', 'Not now', 'Update']);
    expect(document.activeElement).toBe(panel());

    click('Update');
    expect(actions).toEqual(['show', 'download']);
    expect(panel()).not.toBeNull();
  });

  it('can skip the version, or only close the screen', () => {
    show({ status: 'available', update });
    click('Skip this version');
    expect(actions).toEqual(['show', 'skip', 'hide']);
    expect(panel()).toBeNull();

    actions = [];
    show({ status: 'available', update });
    click('Not now');
    expect(actions).toEqual(['show', 'hide']);

    actions = [];
    show({ status: 'available', update });
    atom.commands.dispatch(panel(), 'core:cancel');
    expect(actions).toEqual(['show', 'hide']);
    expect(panel()).toBeNull();
  });

  it('leaves out everything from the notes that could do harm', () => {
    show({
      status: 'available',
      update: {
        ...update,
        notes:
          '<img src="https://example.com/x.png"><script>window.hacked = true</script><b class="btn" onclick="hack()">Text</b><form><input></form>',
      },
    });
    const notes = panel().querySelector('.updates-panel-notes');
    expect(notes.textContent.trim()).toBe('Text');
    expect(notes.querySelector('img, script, form, input')).toBeNull();
    expect(notes.querySelector('b').attributes.length).toBe(0);
  });

  it('links to the download if the app can’t replace itself', () => {
    show({ status: 'available', update, problem: 'Move it first.' });
    expect(panel().querySelector('.text-warning')).toHaveText('Move it first.');
    expect(labels()).toEqual([
      'Skip this version',
      'Not now',
      'Open download page',
    ]);
    click('Open download page');
    expect(actions).toEqual(['show', 'open-page']);
  });

  it('shows the progress without replacing the buttons', () => {
    show({ status: 'downloading', update, received: 0 });
    const [button] = panel().querySelectorAll('button');
    setState({ status: 'downloading', update, received: 50 * 1000 * 1000 });
    expect(panel().querySelector('progress').value).toBe(50 * 1000 * 1000);
    expect(panel().querySelector('.updates-panel-details')).toHaveText(
      '50 of 200 MB',
    );
    expect(panel().querySelector('button')).toBe(button);

    setState({ status: 'preparing', update });
    expect(title()).toBe('Preparing Quark 2.1.0');
    setState({ status: 'ready', update });
    expect(labels()).toEqual(['Install when I quit', 'Restart and update']);
    click('Restart and update');
    expect(actions).toEqual(['show', 'restart']);
  });

  it('offers to try again what has failed', () => {
    const error = { message: 'The download is damaged.' };
    show({ status: 'failed', update, error: { ...error, action: 'download' } });
    expect(title()).toBe('Quark 2.1.0 couldn’t be downloaded');
    click('Try again');
    setState({ status: 'failed', error: { ...error, action: 'check' } });
    expect(title()).toBe('Quark couldn’t check for updates');
    expect(labels()).toEqual(['Close', 'Try again']);
    click('Try again');
    expect(actions).toEqual(['show', 'download', 'check']);
  });

  it('says that there is nothing new', () => {
    show({ status: 'checking' });
    expect(title()).toBe('Checking for updates…');
    setState({ status: 'current' });
    expect(title()).toBe('Quark is up to date');
  });

  it('keeps the focus until it is closed, and then gives it back', () => {
    show({ status: 'available', update });
    const input = document.createElement('input');
    workspaceElement.append(input);
    input.focus();
    expect(document.activeElement).toBe(panel());
    click('Not now');
    expect(document.activeElement).toBe(input);
    input.remove();
  });

  it('makes room for another dialog', () => {
    show({ status: 'available', update });
    const other = atom.workspace.addModalPanel({
      item: document.createElement('div'),
    });
    expect(panel()).toBeNull();
    expect(actions).toEqual(['show', 'hide']);
    other.destroy();
  });

  it('uses a notification when the screen has been closed', () => {
    setState({ status: 'ready', update });
    receive('updates:notify');
    expect(panel()).toBeNull();
    const [notification] = notifications();
    expect(notification.getMessage()).toBe('Quark 2.1.0 is ready');
    notification.getOptions().buttons[0].onDidClick();
    expect(actions).toEqual(['restart']);
  });

  it('says whether the last update worked', () => {
    receive('updates:result', { version: '2.1.0' });
    receive('updates:result', { version: '2.1.0', error: 'EACCES' });
    expect(
      notifications().map((item) => [item.getType(), item.getMessage()]),
    ).toEqual([
      ['success', 'Quark was updated to 2.1.0'],
      ['error', 'Quark 2.1.0 couldn’t be installed'],
    ]);
  });
});
