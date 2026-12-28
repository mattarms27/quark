const path = require('path');
const { CompositeDisposable, Disposable } = require('atom');
const ShortcutDialog = require('./shortcut-dialog');
const ShortcutsFile = require('./shortcuts-file');

module.exports = {
  activate() {
    this.subscriptions = new CompositeDisposable(
      new Disposable(() => {
        if (this.dialog) this.dialog.close();
      }),
      atom.commands.add('atom-workspace', {
        'agent-sidecar-shortcuts:add': () => {
          const folder = getProjectFolder();
          if (folder) this.add(new ShortcutsFile(folder));
        },
      }),
    );
  },

  deactivate() {
    this.subscriptions.dispose();
  },

  consumeSidecar(sidecar) {
    const menu = sidecar.addMenu({
      id: 'shortcuts',
      name: 'Shortcuts',
      icon: 'zap',
      getItems: () => this.getItems(),
    });
    this.subscriptions.add(menu);
    return menu;
  },

  consumeTerminal(terminal) {
    this.terminal = terminal;
    return new Disposable(() => {
      this.terminal = null;
    });
  },

  getItems() {
    const folder = getProjectFolder();
    if (!folder) {
      return [
        {
          label: 'No project',
          description: 'Shortcuts belong to a project folder. Open one first.',
          disabled: true,
        },
      ];
    }

    const file = new ShortcutsFile(folder);
    let shortcuts;
    try {
      shortcuts = file.getShortcuts();
    } catch (error) {
      return [
        {
          label: `Fix ${atom.project.relativize(file.path)}`,
          icon: 'alert',
          description: error.message,
          onSelect: () => atom.workspace.open(file.path),
        },
      ];
    }

    return [
      ...shortcuts.map((shortcut) => ({
        label: shortcut.name,
        description: shortcut.command,
        truncate: true,
        onSelect: () => this.run(shortcut, folder),
        action: {
          icon: 'pencil',
          label: `Edit ${shortcut.name}`,
          onSelect: () => this.edit(file, shortcut),
        },
      })),
      {
        label: 'Add command shortcut',
        icon: 'plus',
        // The menu changes with the current file in that case.
        description:
          atom.project.getPaths().length > 1
            ? `To ${path.basename(folder)}`
            : null,
        footer: true,
        onSelect: () => this.add(file),
      },
    ];
  },

  async run({ name, command }, folder) {
    if (!this.terminal) {
      atom.notifications.addWarning(
        'Shortcuts need the package agent-sidecar-terminal, which is disabled.',
      );
      return;
    }
    try {
      await this.terminal.run({ command, cwd: folder });
    } catch (error) {
      atom.notifications.addError(`“${name}” could not be run`, {
        detail: error.message,
      });
    }
  },

  add(file) {
    this.showDialog({ onSave: (shortcut) => file.add(shortcut) });
  },

  edit(file, shortcut) {
    this.showDialog({
      shortcut,
      onSave: (changes) => file.update(shortcut, changes),
      onDelete: () => file.remove(shortcut),
    });
  },

  showDialog(options) {
    if (this.dialog) this.dialog.close();
    this.dialog = new ShortcutDialog(options);
  },
};

// The project folder of the current file, or else the first one.
function getProjectFolder() {
  const editor = atom.workspace.getActiveTextEditor();
  const [projectPath] = atom.project.relativizePath(
    (editor && editor.getPath()) || '',
  );
  return projectPath || atom.project.getPaths()[0] || null;
}
