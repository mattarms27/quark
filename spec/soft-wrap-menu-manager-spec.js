const SoftWrapMenuManager = require('../src/soft-wrap-menu-manager');

describe('SoftWrapMenuManager', () => {
  let checked, editor, manager, workspaceElement;

  const run = (command, target = workspaceElement) =>
    atom.commands.dispatch(target, command);
  const state = () => ({
    wrap: checked['editor:toggle-soft-wrap'],
    atEdge: checked['editor:soft-wrap-at-window-edge'],
    atGuide: checked['editor:soft-wrap-at-guide'],
  });

  beforeEach(async () => {
    checked = {};
    workspaceElement = atom.workspace.getElement();
    jasmine.attachToDOM(workspaceElement);
    manager = new SoftWrapMenuManager({
      menu: { setChecked: (command, value) => (checked[command] = value) },
      commands: atom.commands,
      config: atom.config,
      workspace: atom.workspace,
    });
    editor = await atom.workspace.open('sample.js');
  });

  afterEach(() => manager.destroy());

  it('shows whether and where the lines of the current editor are wrapped', async () => {
    expect(state()).toEqual({ wrap: false, atEdge: true, atGuide: false });
    editor.setSoftWrapped(true);
    expect(state()).toEqual({ wrap: true, atEdge: true, atGuide: false });

    await atom.workspace.open('sample.txt');
    expect(state().wrap).toBe(false);
    await atom.workspace.open('sample.js');
    expect(state().wrap).toBe(true);

    atom.config.set('editor.softWrapAtPreferredLineLength', true);
    expect(state()).toEqual({ wrap: true, atEdge: false, atGuide: true });
  });

  it('shows that nothing is wrapped without an editor', () => {
    editor.setSoftWrapped(true);
    editor.destroy();
    expect(state()).toEqual({ wrap: false, atEdge: true, atGuide: false });
    run('editor:toggle-soft-wrap');
    run('editor:soft-wrap-at-guide');
    expect(state()).toEqual({ wrap: false, atEdge: false, atGuide: true });
  });

  it('toggles soft wrap, also while something else has the focus', () => {
    run('editor:toggle-soft-wrap', editor.getElement());
    expect(editor.isSoftWrapped()).toBe(true);
    expect(state().wrap).toBe(true);

    const panel = document.createElement('div');
    atom.workspace.addRightPanel({ item: panel });
    run('editor:toggle-soft-wrap', panel);
    expect(editor.isSoftWrapped()).toBe(false);
    expect(state().wrap).toBe(false);
  });

  it('turns soft wrap on when a place to wrap is chosen', () => {
    run('editor:soft-wrap-at-guide');
    expect(editor.isSoftWrapped()).toBe(true);
    expect(state()).toEqual({ wrap: true, atEdge: false, atGuide: true });

    run('editor:soft-wrap-at-window-edge');
    expect(editor.isSoftWrapped()).toBe(true);
    expect(state()).toEqual({ wrap: true, atEdge: true, atGuide: false });
  });
});
