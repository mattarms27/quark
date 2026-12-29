// The easter egg behind `pnpm start --i-cant-code`: mash the keyboard, and the code of
// the open file or project appears as if you were typing it. Nothing is ever saved.
//
// The main process starts it apart from other editors, with a temporary folder for its
// state, see `larpMode` in `src/main-process/`.

const path = require('path');
const { CompositeDisposable, Disposable } = require('event-kit');
const Decoy = require('./decoy');
const findCode = require('./find-code');

// These change files on the disk, and some are just one key in the tree view.
const BLOCKED_COMMANDS = new Set([
  'tree-view:add-file',
  'tree-view:add-folder',
  'tree-view:cut',
  'tree-view:duplicate',
  'tree-view:move',
  'tree-view:paste',
  'tree-view:remove',
  'tree-view:rename',
]);

const MODIFIER_KEYS = new Set([
  'Alt',
  'AltGraph',
  'CapsLock',
  'Control',
  'Fn',
  'Meta',
  'Shift',
]);

const HINT = 'Mash the keyboard to write code. Your files won’t change.';
const NO_CODE_HINT = 'Open a file or project first, then mash the keyboard.';
const FINISHED_HINT = 'That’s all the code. Press Esc to see how you did.';

class LarpMode {
  constructor() {
    this.decoys = new WeakMap();
    this.seenPaths = new Set();
    this.session = null;
    this.handleKeydown = this.handleKeydown.bind(this);
    this.subscriptions = new CompositeDisposable();
  }

  start() {
    this.subscriptions.add(
      atom.themes.requireStylesheet(path.join(__dirname, 'larp-mode.less')),
    );
    this.protectFiles();

    this.hint = document.createElement('div');
    this.hint.className = 'larp-mode-hint';
    this.hintPanel = atom.workspace.addBottomPanel({ item: this.hint });
    this.showHint(HINT);

    // Before the keymaps, which listen on the document.
    window.addEventListener('keydown', this.handleKeydown, true);
    this.subscriptions.add(
      new Disposable(() => {
        window.removeEventListener('keydown', this.handleKeydown, true);
        this.hintPanel.destroy();
      }),
    );
  }

  destroy() {
    this.subscriptions.dispose();
  }

  protectFiles() {
    const { workspace } = atom;
    const { openTextFile, replace } = workspace;
    workspace.openTextFile = (uri) => this.openDecoy(uri);
    workspace.replace = () => {
      this.showBlockedMessage();
      return Promise.resolve([]);
    };
    this.subscriptions.add(
      new Disposable(() => Object.assign(workspace, { openTextFile, replace })),
      atom.commands.onWillDispatch((event) => {
        if (!BLOCKED_COMMANDS.has(event.type)) return;
        event.stopImmediatePropagation();
        this.showBlockedMessage();
      }),
    );
  }

  showBlockedMessage() {
    atom.notifications.addInfo('LARP mode doesn’t change your files.');
  }

  showHint(text) {
    this.hint.textContent = text;
    this.hintPanel.show();
  }

  async openDecoy(uri) {
    const decoy = await Decoy.open(atom.project.resolvePath(uri));
    if (!decoy) {
      atom.notifications.addInfo('That isn’t code. Open a text file instead.');
      return;
    }
    this.decoys.set(decoy.editor, decoy);
    if (decoy.path) this.seenPaths.add(decoy.path);
    return decoy.editor;
  }

  getActiveDecoy() {
    return this.decoys.get(
      atom.workspace.getCenter().getActivePane().getActiveItem(),
    );
  }

  handleKeydown(event) {
    if (isTextField(event.target)) return;

    const { key } = event;
    if (MODIFIER_KEYS.has(key)) return;
    // Shortcuts still work. On Windows, AltGr is reported as Ctrl and Alt.
    const isShortcut = event.metaKey || event.ctrlKey;
    if (isShortcut && !event.getModifierState('AltGraph')) return;
    // Until the mashing starts, arrows and so on can be used to pick a file.
    if (!this.session && key.length > 1) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    if (key === 'Escape') {
      this.finish();
    } else {
      this.mash(key);
    }
  }

  mash(key) {
    const decoy = this.getActiveDecoy();
    const hasCode = decoy && !decoy.isFinished();

    if (!this.session) {
      if (!hasCode && atom.project.getPaths().length === 0) {
        this.showHint(NO_CODE_HINT);
        return;
      }
      this.session = {
        startTime: Date.now(),
        endTime: Date.now(),
        keys: [],
        characterCount: 0,
        paths: new Set(),
      };
      this.hintPanel.hide();
    }

    const { session } = this;
    session.keys.push(key);
    session.endTime = Date.now();
    if (hasCode) {
      const element = decoy.editor.getElement();
      if (!element.hasFocus()) element.focus();
      session.characterCount += decoy.write(2 + Math.floor(Math.random() * 4));
      session.paths.add(decoy.path);
      this.hintPanel.hide();
    } else {
      this.openNextFile();
    }
  }

  openNextFile() {
    if (!this.openingPromise) {
      const open = async () => {
        const nextPath = await findCode(
          atom.project.getPaths(),
          this.seenPaths,
        );
        if (nextPath) {
          await atom.workspace.open(nextPath);
        } else if (this.session) {
          this.showHint(FINISHED_HINT);
        }
      };
      this.openingPromise = open().finally(() => {
        this.openingPromise = null;
      });
    }
    return this.openingPromise;
  }

  finish() {
    this.session = null;
    this.showHint(HINT);
  }
}

// Whether the user is typing something that isn't code, such as a file name in the
// fuzzy finder.
function isTextField(element) {
  if (!element.closest) return false;
  const editorElement = element.closest('atom-text-editor');
  if (editorElement) {
    return !atom.workspace.getTextEditors().includes(editorElement.getModel());
  }
  return Boolean(
    element.closest(
      'input, textarea, select, .native-key-bindings, atom-panel.modal',
    ),
  );
}

module.exports = {
  LarpMode,

  start() {
    const larpMode = new LarpMode();
    larpMode.start();
    return larpMode;
  },
};
