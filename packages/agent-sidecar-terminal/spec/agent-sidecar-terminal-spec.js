const fs = require('fs');
const os = require('os');
const path = require('path');

describe('Agent sidecar terminal', () => {
  let workspaceElement, sidecar, directory, terminal;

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
  const type = (data) => terminalView().terminal.input(data);
  const until = async (description, condition) => {
    const end = performance.now() + 15000;
    while (!condition()) {
      if (performance.now() > end) {
        const view = terminalView();
        throw new Error(`${description}: ${view ? text() : 'no terminal'}`);
      }
      await new Promise((resolve) => window.realSetTimeout(resolve, 20));
    }
  };

  beforeEach(async () => {
    jasmine.useRealClock();
    window.realSetTimeout = window.setTimeout;

    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-')),
    );
    atom.project.setPaths([directory]);
    spyOnProcessShell();

    workspaceElement = atom.workspace.getElement();
    workspaceElement.style.width = '1000px';
    workspaceElement.style.height = '500px';
    jasmine.attachToDOM(workspaceElement);

    terminal = (
      await atom.packages.activatePackage('agent-sidecar-terminal')
    ).mainModule.provideTerminal();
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
    await until('no output', () =>
      text().includes(`in ${directory} with 42 []`),
    );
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
      text().includes(`size: ${terminal.rows} ${terminal.cols}`),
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
      '.agent-sidecar-confirmation',
    );
    expect(confirmation.textContent).toContain(
      'Any active processes running in the terminal will be terminated.',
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

  describe('running a command for another package', () => {
    const confirmation = () =>
      workspaceElement.querySelector('.agent-sidecar-confirmation');
    const isAtPrompt = async () => {
      const state = await terminalView().shell.getState();
      return state && state.ready;
    };
    const untilPrompt = async () => {
      while (!(await isAtPrompt())) {
        await new Promise((resolve) => window.realSetTimeout(resolve, 20));
      }
    };

    it('opens the terminal, types the command and runs it', async () => {
      const writes = [];
      const result = terminal.run({
        command: 'echo "ran $((40 + 2)) 🎉"',
        cwd: directory,
      });
      expect(sidecar.getActiveTool().id).toBe('terminal');
      const { shell } = terminalView();
      const { write } = shell;
      shell.write = (data) => {
        writes.push(data);
        write.call(shell, data);
      };
      expect(await result).toBe(true);
      await until('no output', () => text().includes('ran 42 🎉'));
      // One write for the line that is cleared, some for the command and one for
      // the enter key.
      expect(writes.length).toBeGreaterThan(5);
      expect(writes.slice(1).join('')).toBe('echo "ran $((40 + 2)) 🎉"\r');
    });

    it('replaces what was typed but not run', async () => {
      open();
      await untilPrompt();
      type('echo unfinished');
      await terminal.run({ command: 'echo "ran $((40 + 2))"' });
      await until('no output', () => /\nran 42/.test(text()));
      expect(text()).not.toMatch(/\nunfinished/);
    });

    it('goes to the folder first', async () => {
      const folder = path.join(directory, "it's here");
      fs.mkdirSync(folder);
      open();
      await untilPrompt();
      await terminal.run({ command: 'echo "in $(pwd -P)."', cwd: folder });
      await until('other folder', () => text().includes(`in ${folder}.`));
      await untilPrompt();
      await terminal.run({ command: 'echo "again $((40 + 2))"', cwd: folder });
      await until('no output', () => text().includes('again 42'));
      expect(text().match(/cd '/g).length).toBe(1);
    });

    it('asks before it stops what is running', async () => {
      await terminal.run({ command: 'sleep 100' });
      const second = terminal.run({ command: 'echo "ran $((40 + 2))"' });
      await until('not asked', confirmation);
      expect(confirmation().textContent).toContain(
        '“sleep 100” is still running',
      );
      confirmation().querySelector('.btn-error').click();
      expect(await second).toBe(true);
      await until('no output', () => text().includes('ran 42'));
    });

    it('stops programs that ignore being interrupted', async () => {
      await terminal.run({
        command: `perl -e '$SIG{INT} = "IGNORE"; $| = 1; print "up\\n"; sleep 100'`,
      });
      await until('not started', () => /\nup/.test(text()));
      const second = terminal.run({ command: 'echo "ran $((40 + 2))"' });
      await until('not asked', confirmation);
      confirmation().querySelector('.btn-error').click();
      expect(await second).toBe(true);
      await until('no output', () => text().includes('ran 42'));
    });

    it('does nothing if the answer is no', async () => {
      await terminal.run({ command: 'sleep 100' });
      const second = terminal.run({ command: 'echo "ran $((40 + 2))"' });
      await until('not asked', confirmation);
      confirmation().querySelector('.btn:not(.btn-error)').click();
      expect(await second).toBe(false);
      expect((await terminalView().shell.getState()).program).toBe('sleep');
      expect(text()).not.toContain('echo');
    });

    it('keeps other keys out of the command, and stops on ctrl-c', async () => {
      open();
      await untilPrompt();
      const press = (key, options) => {
        const event = new KeyboardEvent('keydown', {
          key,
          keyCode: key.toUpperCase().charCodeAt(0),
          bubbles: true,
          cancelable: true,
          ...options,
        });
        terminalView().terminal.textarea.dispatchEvent(event);
        return event;
      };
      const command = `echo "ran $((40 + 2))" ${'#'.repeat(300)}`;
      const result = terminal.run({ command });
      await until('not typed', () => text().includes('###'));
      expect(press('x').defaultPrevented).toBe(true);
      press('c', { ctrlKey: true });
      expect(await result).toBe(false);
      await untilPrompt();
      expect(text()).not.toContain('ran 42');
    });

    it('starts a new session if the last one has failed', async () => {
      process.env.SHELL = '/does/not/exist';
      open();
      await until('no message', () => /could not be|exited/.test(text()));
      process.env.SHELL = '/bin/sh';
      await terminal.run({ command: 'echo "ran $((40 + 2))"' });
      await until('no output', () => text().includes('ran 42'));
    });

    it('gives up when the session is killed', async () => {
      const result = terminal.run({ command: '#'.repeat(500) });
      sidecar.endSession(sidecar.getActiveTool());
      expect(await result).toBe(false);
    });
  });

  it('uses the colors of a new theme, also if its styles are loaded late', async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    const subscription = atom.themes.onDidChangeActiveThemes(() =>
      terminalView().element.style.setProperty(
        '--terminal-background',
        '#123456',
      ),
    );
    atom.themes.emitter.emit('did-change-active-themes');
    subscription.dispose();
    await until(
      'old color',
      () => terminalView().terminal.options.theme.background === '#123456',
    );
  });

  it("follows the editor's font", async () => {
    open();
    await until('no size', () => terminalView().shell.started);
    atom.config.set('editor.fontSize', 20);
    expect(terminalView().terminal.options.fontSize).toBe(20);
  });
});
