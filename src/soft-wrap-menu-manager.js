const { CompositeDisposable, Disposable } = require('event-kit');

const TOGGLE = 'editor:toggle-soft-wrap';
const WRAP_AT_WINDOW_EDGE = 'editor:soft-wrap-at-window-edge';
const WRAP_AT_GUIDE = 'editor:soft-wrap-at-guide';
const WRAP_AT_GUIDE_SETTING = 'editor.softWrapAtPreferredLineLength';

// Provides the commands of the "Soft Wrap" menu, and keeps its checkmarks up to
// date with the current editor.
//
// Whether lines are wrapped belongs to each editor. Where they are wrapped is a
// setting for all of them.
module.exports = class SoftWrapMenuManager {
  constructor({ menu, commands, config, workspace }) {
    this.menu = menu;
    this.config = config;
    this.workspace = workspace;
    this.editorSubscription = new Disposable();
    this.subscriptions = new CompositeDisposable(
      // On the workspace, so that they also work while something else than the
      // editor has the focus.
      commands.add('atom-workspace', {
        [TOGGLE]: () => {
          const editor = workspace.getActiveTextEditor();
          if (editor) editor.toggleSoftWrapped();
        },
        [WRAP_AT_WINDOW_EDGE]: () => this.wrap({ atGuide: false }),
        [WRAP_AT_GUIDE]: () => this.wrap({ atGuide: true }),
      }),
      workspace.observeActiveTextEditor((editor) => {
        this.editorSubscription.dispose();
        this.editorSubscription = new CompositeDisposable();
        if (editor) {
          this.editorSubscription.add(
            editor.onDidChangeSoftWrapped(() => this.update()),
            // Settings can be different for each language.
            editor.onDidChangeGrammar(() => this.update()),
          );
        }
        this.update();
      }),
      config.onDidChange(WRAP_AT_GUIDE_SETTING, () => this.update()),
    );
  }

  destroy() {
    this.subscriptions.dispose();
    this.editorSubscription.dispose();
  }

  // Choosing where to wrap lines also turns that on, since nothing would happen
  // otherwise.
  wrap({ atGuide }) {
    this.config.set(WRAP_AT_GUIDE_SETTING, atGuide);
    const editor = this.workspace.getActiveTextEditor();
    if (editor) editor.setSoftWrapped(true);
  }

  update() {
    const editor = this.workspace.getActiveTextEditor();
    const atGuide = this.config.get(
      WRAP_AT_GUIDE_SETTING,
      editor ? { scope: editor.getRootScopeDescriptor() } : {},
    );
    this.menu.setChecked(TOGGLE, Boolean(editor && editor.isSoftWrapped()));
    this.menu.setChecked(WRAP_AT_WINDOW_EDGE, !atGuide);
    this.menu.setChecked(WRAP_AT_GUIDE, atGuide);
  }
};
