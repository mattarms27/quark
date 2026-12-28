const fs = require('fs');
const { CompositeDisposable, Disposable } = require('atom');
const TerminalView = require('./terminal-view');

module.exports = {
  activate() {
    this.subscriptions = new CompositeDisposable(
      atom.styles.addStyleSheet(
        fs.readFileSync(require.resolve('@xterm/xterm/css/xterm.css'), 'utf8'),
        { sourcePath: 'agent-sidecar-terminal-xterm', priority: -1 },
      ),
    );
  },

  deactivate() {
    this.subscriptions.dispose();
  },

  consumeSidecar(sidecar) {
    const tool = sidecar.addTool({
      id: 'terminal',
      name: 'Terminal',
      icon: 'terminal',
      killWarning:
        'Any active processes running in the terminal will be terminated.',
      createView: ({ endSession }) => {
        this.view = new TerminalView({
          endSession,
          confirm: (options) => {
            // It may have been closed since, or be behind another tool.
            tool.open();
            sidecar.confirm(options);
          },
        });
        return this.view;
      },
    });
    this.openTerminal = () => {
      // Start over if only the message why the last shell ended is left.
      const { view } = this;
      if (view && view.hasEnded && !view.destroyed) view.endSession();
      tool.open();
      return this.view;
    };

    const subscription = new Disposable(() => {
      tool.dispose();
      this.view = null;
      this.openTerminal = null;
    });
    this.subscriptions.add(subscription);
    return subscription;
  },

  provideTerminal() {
    return {
      // Open the terminal, type a command into it and run that.
      //
      // * `command` The command, on a single line.
      // * `cwd` (optional) The folder to run it in.
      //
      // Returns a {Promise} for whether it was run. It isn't if the user doesn't
      // want to stop what is running already, or interrupts it.
      run: async ({ command, cwd }) => {
        if (!this.openTerminal) return false;
        return this.openTerminal().run({ command, cwd });
      },
    };
  },
};
