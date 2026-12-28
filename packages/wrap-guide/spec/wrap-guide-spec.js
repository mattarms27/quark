const { getWrapGuides, getLeftPosition } = require('./helpers');

const {
  it,
  fit,
  ffit,
  afterEach,
  beforeEach,
  conditionPromise,
} = require('./async-spec-helpers');

describe('Wrap Guide', () => {
  let editor,
    editorElement,
    wrapGuide = [];

  beforeEach(async () => {
    jasmine.useRealClock();
    atom.config.set('editor.softWrap', true);
    await atom.packages.activatePackage('wrap-guide');

    editor = await atom.workspace.open('sample.js');
    editorElement = editor.getElement();
    wrapGuide = editorElement.querySelector('.wrap-guide-container');

    jasmine.attachToDOM(atom.views.getView(atom.workspace));
  });

  describe('package activation', () => {
    it('appends a wrap guide to all existing and new editors', async () => {
      expect(atom.workspace.getTextEditors().length).toBe(1);
      expect(getWrapGuides().length).toBe(1);
      expect(getLeftPosition(getWrapGuides()[0])).toBeGreaterThan(0);

      atom.workspace.getActivePane().splitRight({ copyActiveItem: true });
      expect(atom.workspace.getTextEditors().length).toBe(2);
      // The new editor gets its settings a moment later.
      await conditionPromise(() => getWrapGuides().length === 2);
      expect(getLeftPosition(getWrapGuides()[0])).toBeGreaterThan(0);
      expect(getLeftPosition(getWrapGuides()[1])).toBeGreaterThan(0);
    });

    it('positions the guide at the configured column', () => {
      const width = editor.getDefaultCharWidth() * wrapGuide.getDefaultColumn();
      expect(width).toBeGreaterThan(0);
      expect(
        Math.abs(getLeftPosition(wrapGuide.firstChild) - width),
      ).toBeLessThan(1);
      expect(wrapGuide.firstChild).toBeVisible();
    });
  });

  it('is hidden by default', async () => {
    atom.config.unset('editor.softWrap');
    editor = await atom.workspace.open('sample.txt');
    expect(editor.isSoftWrapped()).toBe(false);
    expect(
      editor.getElement().querySelector('.wrap-guide-container'),
    ).not.toBeVisible();
  });

  describe('package deactivation', () => {
    beforeEach(async () => {
      await atom.packages.deactivatePackage('wrap-guide');
    });

    it('disposes of all wrap guides', () => {
      expect(getWrapGuides().length).toBe(0);
    });
  });
});
