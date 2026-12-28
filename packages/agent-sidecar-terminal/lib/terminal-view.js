const { CompositeDisposable } = require('atom');
const { Terminal } = require('@xterm/xterm');
const { FitAddon } = require('@xterm/addon-fit');
const Shell = require('./shell');

const COLORS = [
  'background',
  'foreground',
  'cursor',
  'selection-background',
  ...['', 'bright-'].flatMap(prefix =>
    ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'].map(
      color => prefix + color
    )
  )
];

module.exports = class TerminalView {
  constructor({ endSession }) {
    this.element = document.createElement('div');
    this.element.classList.add('agent-sidecar-terminal');
    this.screen = document.createElement('div');
    this.screen.classList.add('agent-sidecar-terminal-screen');
    this.element.append(this.screen);

    this.terminal = new Terminal({
      fontFamily: atom.config.get('editor.fontFamily'),
      fontSize: atom.config.get('editor.fontSize'),
      // Keep text readable that uses a color close to the theme's background.
      minimumContrastRatio: 3,
      scrollback: 10000
    });
    this.fitAddon = new FitAddon();
    this.terminal.loadAddon(this.fitAddon);

    // Nothing can be measured before the element is in the document. The observer
    // is called as soon as it is, and whenever it's resized or shown again.
    this.resizeObserver = new ResizeObserver(() =>
      requestAnimationFrame(() => this.layout())
    );
    this.resizeObserver.observe(this.screen);

    this.shell = new Shell({
      cwd: getWorkingDirectory(),
      onData: (data, done) => this.terminal.write(data, done),
      onExit: ({ exitCode, error }) => {
        if (error) {
          this.terminal.write(`\r\nThe shell could not be started: ${error}\r\n`);
        } else if (exitCode !== 0 && !this.usedByUser) {
          // Closing would hide why it failed.
          this.terminal.write(`\r\nThe shell exited with code ${exitCode}.\r\n`);
        } else {
          endSession();
        }
      }
    });
    this.terminal.onData(data => {
      this.usedByUser = true;
      this.shell.write(data);
    });
    this.terminal.onResize(({ cols, rows }) => this.shell.resize(cols, rows));

    const handle = callback => event => {
      event.stopPropagation();
      callback();
    };
    this.subscriptions = new CompositeDisposable(
      atom.commands.add(this.element, {
        'core:copy': handle(() => this.copy()),
        'core:paste': handle(() => this.terminal.paste(atom.clipboard.read())),
        'core:select-all': handle(() => this.terminal.selectAll()),
        'agent-sidecar-terminal:clear': handle(() => this.terminal.clear())
      }),
      atom.config.onDidChange('editor.fontFamily', ({ newValue }) => {
        this.terminal.options.fontFamily = newValue;
        this.layout();
      }),
      atom.config.onDidChange('editor.fontSize', ({ newValue }) => {
        this.terminal.options.fontSize = newValue;
        this.layout();
      }),
      // The styles of packages are updated by another listener, which can be called
      // after this one.
      atom.themes.onDidChangeActiveThemes(() =>
        queueMicrotask(() => {
          if (!this.destroyed) this.updateColors();
        })
      )
    );
  }

  destroy() {
    this.destroyed = true;
    this.subscriptions.dispose();
    this.resizeObserver.disconnect();
    this.shell.kill();
    this.terminal.dispose();
  }

  focus() {
    this.layout();
    this.terminal.focus();
  }

  layout() {
    if (this.destroyed || this.screen.offsetWidth === 0) return;

    if (!this.terminal.element) {
      this.updateColors();
      this.terminal.open(this.screen);
    }
    this.fitAddon.fit();
    // Does nothing if the shell has been started already.
    this.shell.start(this.terminal.cols, this.terminal.rows);
  }

  copy() {
    if (this.terminal.hasSelection()) {
      atom.clipboard.write(this.terminal.getSelection());
    }
  }

  // The stylesheet derives the colors from the syntax theme.
  updateColors() {
    const style = getComputedStyle(this.element);
    const theme = {};
    for (const color of COLORS) {
      const name = color.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
      theme[name] = style.getPropertyValue(`--terminal-${color}`).trim();
    }
    this.terminal.options.theme = theme;
  }
};

// The project folder of the current file, or else the first one.
function getWorkingDirectory() {
  const editor = atom.workspace.getActiveTextEditor();
  const [projectPath] = atom.project.relativizePath(
    (editor && editor.getPath()) || ''
  );
  return projectPath || atom.project.getPaths()[0] || null;
}
