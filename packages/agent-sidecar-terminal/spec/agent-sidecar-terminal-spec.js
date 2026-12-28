const fs = require('fs');
const os = require('os');
const path = require('path');

describe('Agent sidecar terminal', () => {
  let workspaceElement, sidecar, directory;

  const terminalView = () => sidecar.views.get('terminal');
  const open = () =>
    atom.commands.dispatch(workspaceElement, 'agent-sidecar:open-terminal');
  const text = () => {
    const { active } = terminalView().terminal.buffer;
    let result = '';
    for (let i = 0; i < active.length; i++) {
      const line = active.getLine(i);
      result += (line.isWrapped ? '' : '\n') + line.translateToString(true);
    }
    return result;
  };
  const type = data => terminalView().terminal.input(data);
  const until = async (description, condition) => {
    const end = performance.now() + 15000;
    while (!condition()) {
      if (performance.now() > end) {
        const view = terminalView();
        throw new Error(`${description}: ${view ? text() : 'no terminal'}`);
      }
      await new Promise(resolve => window.realSetTimeout(resolve, 20));
    }
  };

  beforeEach(async () => {
    jasmine.useRealClock();
    window.realSetTimeout = window.setTimeout;

    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-'))
    );
    atom.project.setPaths([directory]);
    spyOnProcessShell();

    workspaceElement = atom.workspace.getElement();
    workspaceElement.style.width = '1000px';
    workspaceElement.style.height = '500px';
    jasmine.attachToDOM(workspaceElement);

    await atom.packages.activatePackage('agent-sidecar-terminal');
    const { mainModule } = await atom.packages.activatePackage('agent-sidecar');
    sidecar = mainModule.sidecar;
  });

  let previousShell;
  // Don't depend on the configuration of the shell of whoever runs this.
  function spyOnProcessShell() {
    previousShell = process.env.SHELL;
    process.env.SHELL = '/bin/sh';
  }

  afterEach(async () => {
    process.env.SHELL = previousShell;
    await atom.packages.deactivatePackage('agent-sidecar-terminal');
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('runs a shell in the project folder', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    type('echo "in $(pwd -P) with $((40 + 2)) [$ELECTRON_RUN_AS_NODE]"\r');
    await until('no output', () => text().includes(`in ${directory} with 42 []`));
  });

  it('tells the shell its size', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    sidecar.setWidth(300);
    const { terminal } = terminalView();
    const { cols } = terminal;
    await until('not resized', () => terminal.cols !== cols);
    type('echo "size: $(stty size)"\r');
    await until('wrong size', () =>
      text().includes(`size: ${terminal.rows} ${terminal.cols}`)
    );
  });

  it('keeps running while it is hidden', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    type('sleep 0.3; echo "still $((40 + 2))"\r');
    sidecar.close();
    await until('no output', () => text().includes('still 42'));
    open();
    expect(text()).toContain('still 42');
  });

  it('closes when the shell exits', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    type('exit 3\r');
    await until('still open', () => !terminalView());
    expect(sidecar.getActiveTool()).toBe(null);
  });

  it('ends the processes in it when the session is killed', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    type('echo "pid=$$."; sleep 100\r');
    await until('no pid', () => /pid=\d+\./.test(text()));
    const pid = Number(text().match(/pid=(\d+)\./)[1]);
    const isRunning = () => {
      try {
        return process.kill(pid, 0);
      } catch (error) {
        return false;
      }
    };
    expect(isRunning()).toBe(true);

    atom.commands.dispatch(workspaceElement, 'agent-sidecar:kill-session');
    const confirmation = workspaceElement.querySelector(
      '.agent-sidecar-confirmation'
    );
    expect(confirmation.textContent).toContain(
      'Any active processes running in the terminal will be terminated.'
    );
    expect(isRunning()).toBe(true);
    confirmation.querySelector('.btn-error').click();
    await until('still running', () => !isRunning());
  });

  it('shows why the shell could not be started', async () => {
    process.env.SHELL = '/does/not/exist';
    open();
    await until('no message', () => /could not be started|exited/.test(text()));
    expect(sidecar.getActiveTool()).not.toBe(null);
  });

  it('copies and pastes', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    atom.clipboard.write('echo "pasted $((40 + 2))"');
    atom.commands.dispatch(document.activeElement, 'core:paste');
    type('\r');
    await until('no output', () => text().includes('pasted 42'));

    atom.commands.dispatch(document.activeElement, 'core:select-all');
    atom.commands.dispatch(document.activeElement, 'core:copy');
    expect(atom.clipboard.read()).toContain('pasted 42');
  });

  it('survives endless output', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    type('yes 0123456789 | head -n 200000; echo "done $((40 + 2))"\r');
    await until('did not finish', () => text().includes('done 42'));
  });

  it('uses the colors of a new theme, also if its styles are loaded late', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    const subscription = atom.themes.onDidChangeActiveThemes(() =>
      terminalView().element.style.setProperty('--terminal-background', '#123456')
    );
    atom.themes.emitter.emit('did-change-active-themes');
    subscription.dispose();
    await until(
      'old color',
      () => terminalView().terminal.options.theme.background === '#123456'
    );
  });

  it("follows the editor's font", async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    atom.config.set('editor.fontSize', 20);
    expect(terminalView().terminal.options.fontSize).toBe(20);
  });
});
