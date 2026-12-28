const fs = require('fs');
const { CompositeDisposable } = require('atom');
const TerminalView = require('./terminal-view');

module.exports = {
  activate() {
    this.subscriptions = new CompositeDisposable(
      atom.styles.addStyleSheet(
        fs.readFileSync(require.resolve('@xterm/xterm/css/xterm.css'), 'utf8'),
        { sourcePath: 'agent-sidecar-terminal-xterm', priority: -1 }
      )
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
      createView: ({ endSession }) => new TerminalView({ endSession })
    });
    this.subscriptions.add(tool);
    return tool;
  }
};
