// The easter egg behind `pnpm start --i-cant-code`: mash the keyboard, and the code of
// the open file or project appears as if you were typing it. Nothing is ever saved.
//
// The main process starts it apart from other editors, with a temporary folder for its
// state, see `larpMode` in `src/main-process/`.

const fs = require('fs');
const path = require('path');
const { ipcRenderer } = require('electron');
const remote = require('@electron/remote');
const { CompositeDisposable, Disposable } = require('event-kit');
const Camera = require('./camera');
const Decoy = require('./decoy');
const Dialog = require('./dialog');
const findCode = require('./find-code');
const { drawFilm, drawReport, keysToText, summarize } = require('./report');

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

// Keys that people without a mouse need in a dialog.
const DIALOG_KEYS = new Set([
  ' ',
  'ArrowDown',
  'ArrowUp',
  'End',
  'Enter',
  'Home',
  'PageDown',
  'PageUp',
  'Tab',
]);

// How long the user can go on mashing the keyboard after the report opens.
const COOL_DOWN = 1500;

const HINT = 'Mash the keyboard to write code. Your files won’t change.';
const NO_CODE_HINT = 'Open a file or project first, then mash the keyboard.';
const FINISHED_HINT = 'That’s all the code. Press Esc to see how you did.';

class LarpMode {
  constructor() {
    this.decoys = new WeakMap();
    this.seenPaths = new Set();
    this.session = null;
    this.camera = null;
    this.dialog = null;
    this.coolDownEnd = 0;
    this.handleKeydown = this.handleKeydown.bind(this);
    this.subscriptions = new CompositeDisposable();
  }

  start() {
    const requireStylesheet = () =>
      atom.themes.requireStylesheet(path.join(__dirname, 'larp-mode.less'));
    this.subscriptions.add(
      requireStylesheet(),
      atom.themes.onDidChangeActiveThemes(requireStylesheet),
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
        this.closeDialog();
        if (this.session?.camera) this.session.camera.stop();
      }),
    );

    this.askForCamera();
  }

  destroy() {
    this.subscriptions.dispose();
  }

  askForCamera() {
    this.dialog = new Dialog({
      title: 'So, you can’t code',
      paragraphs: [
        'Open a file or a project, then mash the keyboard. Quark types the code that’s already there. Your files won’t change. Press Esc when you’re done.',
        'Quark can also use your camera to take three photos of you in the first 15 seconds, for the report at the end. They’re only saved if you export the report.',
      ],
      buttons: [
        { label: 'No photos', onClick: () => this.closeDialog() },
        {
          label: 'Use camera',
          className: 'btn-primary',
          onClick: () => {
            this.closeDialog();
            return this.enableCamera();
          },
        },
      ],
    });
  }

  async enableCamera() {
    if (await Camera.requestAccess()) {
      this.camera = new Camera();
    } else {
      atom.notifications.addWarning('Quark can’t use the camera', {
        description:
          'You can still mash the keyboard. To get photos, allow the camera in System Settings under Privacy & Security, then start again.',
        dismissable: true,
      });
    }
  }

  closeDialog() {
    if (this.dialog) this.dialog.close();
    this.dialog = null;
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
    if (!this.dialog && isTextField(event.target)) return;

    const { key } = event;
    if (MODIFIER_KEYS.has(key)) return;
    // Shortcuts still work. On Windows, AltGr is reported as Ctrl and Alt.
    const isShortcut = event.metaKey || event.ctrlKey;
    if (isShortcut && !event.getModifierState('AltGraph')) return;

    if (this.dialog) {
      event.stopImmediatePropagation();
      this.dialog.focus();
      if (!DIALOG_KEYS.has(key) || Date.now() < this.coolDownEnd) {
        event.preventDefault();
      }
      return;
    }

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
        camera: this.camera,
      };
      if (this.camera) this.camera.start();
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
    const { session } = this;
    const { camera } = session;
    const photos = camera ? camera.stop() : [null, null, null];
    let missingPhotoReason = 'Too quick for the camera';
    if (!camera) missingPhotoReason = 'Camera-shy';
    else if (camera.failed) missingPhotoReason = 'The camera didn’t work';

    this.session = null;
    this.hintPanel.hide();
    this.showReport(session, drawFilm(photos, missingPhotoReason));
  }

  showReport(session, film) {
    film.setAttribute('role', 'img');
    film.setAttribute('aria-label', 'Film strip with photos of you');

    const label = document.createElement('label');
    label.textContent = 'What you actually typed';
    label.htmlFor = 'larp-mode-typed-text';
    const textArea = document.createElement('textarea');
    textArea.id = label.htmlFor;
    textArea.className = 'input-textarea native-key-bindings';
    textArea.readOnly = true;
    textArea.spellcheck = false;
    textArea.value = keysToText(session.keys);
    // Otherwise it scrolls to the end when it gets the focus.
    textArea.setSelectionRange(0, 0);
    const typedText = document.createElement('div');
    typedText.className = 'larp-mode-typed-text';
    typedText.append(label, textArea);

    const content = document.createElement('div');
    content.className = 'larp-mode-report-content';
    content.append(film, typedText);

    this.coolDownEnd = Date.now() + COOL_DOWN;
    this.dialog = new Dialog({
      title: 'I can’t code',
      className: 'larp-mode-report',
      paragraphs: [summarize(session).join(' ')],
      content,
      buttons: [
        {
          label: 'Destroy the evidence',
          className: 'btn-error',
          onClick: () => ipcRenderer.send('command', 'application:quit'),
        },
        {
          label: 'Export image',
          className: 'btn-primary',
          onClick: () => this.exportReport(drawReport(session, film)),
        },
      ],
    });
  }

  async exportReport(canvas) {
    const { filePath } = await atom.applicationDelegate.showSaveDialog({
      title: 'Export image',
      defaultPath: path.join(remote.app.getPath('pictures'), 'i-cant-code.png'),
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (!filePath) return;

    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve));
      await fs.promises.writeFile(
        filePath,
        Buffer.from(await blob.arrayBuffer()),
      );
      atom.notifications.addSuccess(`Saved ${path.basename(filePath)}`, {
        detail: filePath,
      });
    } catch (error) {
      atom.notifications.addError('The image could not be saved', {
        detail: error.message,
        dismissable: true,
      });
    }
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
