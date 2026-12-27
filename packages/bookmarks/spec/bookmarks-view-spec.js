describe('Bookmarks package', function () {
  let [workspaceElement, editorElement, editor, bookmarks] = Array.from([]);

  const bookmarkedRangesForEditor = function (editor) {
    const decorationsById = editor.decorationsStateForScreenRowRange(
      0,
      editor.getLastScreenRow(),
    );
    const decorations = Object.keys(decorationsById).map(
      (key) => decorationsById[key],
    );
    return decorations
      .filter((decoration) => decoration.properties.class === 'bookmarked')
      .map((decoration) => decoration.screenRange);
  };

  const getBookmarkedLineNodes = (editorElement) =>
    editorElement.querySelectorAll('.bookmarked');

  beforeEach(function () {
    spyOn(window, 'setImmediate').andCallFake((fn) => fn());
    workspaceElement = atom.views.getView(atom.workspace);

    waitsForPromise(() => atom.workspace.open('sample.js'));

    waitsForPromise(() =>
      atom.packages
        .activatePackage('bookmarks')
        .then((p) => (bookmarks = p.mainModule)),
    );

    return runs(function () {
      jasmine.attachToDOM(workspaceElement);
      editor = atom.workspace.getActiveTextEditor();
      editorElement = atom.views.getView(editor);
      return spyOn(atom, 'beep');
    });
  });

  describe('toggling bookmarks', function () {
    describe('point marker bookmark', function () {
      it('creates a marker when toggled', function () {
        editor.setCursorBufferPosition([3, 10]);
        expect(bookmarkedRangesForEditor(editor)).toEqual([]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [3, 10],
            [3, 10],
          ],
        ]);
      });

      return it('removes marker when toggled', function () {
        editor.setCursorBufferPosition([3, 10]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor).length).toBe(1);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });
    });

    describe('multiple point marker bookmark', function () {
      it('creates multiple markers when toggled', function () {
        editor.setCursorBufferPosition([3, 10]);
        editor.addCursorAtBufferPosition([6, 11]);
        expect(bookmarkedRangesForEditor(editor)).toEqual([]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [3, 10],
            [3, 10],
          ],
          [
            [6, 11],
            [6, 11],
          ],
        ]);
      });

      it('removes multiple markers when toggled', function () {
        editor.setCursorBufferPosition([3, 10]);
        editor.addCursorAtBufferPosition([6, 11]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor).length).toBe(2);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });

      return it('adds and removes multiple markers at the same time', function () {
        editor.setCursorBufferPosition([3, 10]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [3, 10],
            [3, 10],
          ],
        ]);

        editor.addCursorAtBufferPosition([6, 11]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [6, 11],
            [6, 11],
          ],
        ]);

        editor.addCursorAtBufferPosition([8, 8]);
        editor.addCursorAtBufferPosition([11, 8]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [3, 10],
            [3, 10],
          ],
          [
            [8, 8],
            [8, 8],
          ],
          [
            [11, 8],
            [11, 8],
          ],
        ]);

        // reset cursors, and try multiple cursors on same line but different ranges
        editor.setCursorBufferPosition([8, 40]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [3, 10],
            [3, 10],
          ],
          [
            [11, 8],
            [11, 8],
          ],
        ]);

        editor.addCursorAtBufferPosition([3, 0]);
        editor.addCursorAtBufferPosition([11, 0]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [8, 40],
            [8, 40],
          ],
        ]);

        editor.setCursorBufferPosition([8, 0]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });
    });

    describe('single line range marker bookmark', function () {
      it('created a marker when toggled', function () {
        editor.setSelectedBufferRanges([
          [
            [3, 5],
            [3, 10],
          ],
        ]);
        expect(bookmarkedRangesForEditor(editor)).toEqual([]);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');

        return expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [3, 5],
            [3, 10],
          ],
        ]);
      });

      return it('removes marker when toggled', function () {
        editor.setSelectedBufferRanges([
          [
            [3, 5],
            [3, 10],
          ],
        ]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor).length).toBe(1);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });
    });

    describe('multi line range marker bookmark', function () {
      it('created a marker when toggled', function () {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        expect(bookmarkedRangesForEditor(editor)).toEqual([]);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');

        return expect(bookmarkedRangesForEditor(editor)).toEqual([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
      });

      it('removes marker when toggled', function () {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor).length).toBe(1);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });

      it('removes marker when toggled inside bookmark', function () {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor).length).toBe(1);

        editor.setCursorBufferPosition([2, 2]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });

      it('removes marker when toggled outside bookmark on start row', function () {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor).length).toBe(1);

        editor.setCursorBufferPosition([1, 2]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });

      return it('removes marker when toggled outside bookmark on end row', function () {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 8],
          ],
        ]);
        expect(bookmarkedRangesForEditor(editor).length).toBe(0);

        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        expect(bookmarkedRangesForEditor(editor).length).toBe(1);

        editor.setCursorBufferPosition([3, 10]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
      });
    });

    it('toggles proper classes on proper gutter row', function () {
      editor.setCursorBufferPosition([3, 10]);
      expect(getBookmarkedLineNodes(editorElement).length).toBe(0);

      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      let lines = [];

      waitsFor(function () {
        lines = getBookmarkedLineNodes(editorElement);
        return lines.length === 1;
      });

      runs(function () {
        expect(lines[0]).toHaveData('buffer-row', 3);
        return atom.commands.dispatch(
          editorElement,
          'bookmarks:toggle-bookmark',
        );
      });

      return waitsFor(() => getBookmarkedLineNodes(editorElement).length === 0);
    });

    return it('clears all bookmarks', function () {
      editor.setCursorBufferPosition([3, 10]);
      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');

      waitsFor(() => getBookmarkedLineNodes(editorElement).length === 1);

      runs(function () {
        editor.setCursorBufferPosition([5, 0]);
        return atom.commands.dispatch(
          editorElement,
          'bookmarks:toggle-bookmark',
        );
      });

      waitsFor(() => getBookmarkedLineNodes(editorElement).length === 2);

      runs(() =>
        atom.commands.dispatch(editorElement, 'bookmarks:clear-bookmarks'),
      );

      return waitsFor(() => getBookmarkedLineNodes(editorElement).length === 0);
    });
  });

  describe('when a bookmark is invalidated', () =>
    it('creates a marker when toggled', function () {
      editor.setCursorBufferPosition([3, 10]);
      expect(bookmarkedRangesForEditor(editor).length).toBe(0);

      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      expect(bookmarkedRangesForEditor(editor).length).toBe(1);

      editor.setText('');
      return expect(bookmarkedRangesForEditor(editor).length).toBe(0);
    }));

  describe('jumping between bookmarks', function () {
    it('doesnt die when no bookmarks', function () {
      editor.setCursorBufferPosition([5, 10]);

      atom.commands.dispatch(editorElement, 'bookmarks:jump-to-next-bookmark');
      expect(editor.getLastCursor().getBufferPosition()).toEqual([5, 10]);
      expect(atom.beep.callCount).toBe(1);

      atom.commands.dispatch(
        editorElement,
        'bookmarks:jump-to-previous-bookmark',
      );
      expect(editor.getLastCursor().getBufferPosition()).toEqual([5, 10]);
      return expect(atom.beep.callCount).toBe(2);
    });

    describe('with one bookmark', function () {
      beforeEach(function () {
        editor.setCursorBufferPosition([2, 0]);
        return atom.commands.dispatch(
          editorElement,
          'bookmarks:toggle-bookmark',
        );
      });

      it('jump-to-next-bookmark jumps to the right place', function () {
        editor.setCursorBufferPosition([0, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([2, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([2, 0]);

        editor.setCursorBufferPosition([5, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        return expect(editor.getLastCursor().getBufferPosition()).toEqual([
          2, 0,
        ]);
      });

      return it('jump-to-previous-bookmark jumps to the right place', function () {
        editor.setCursorBufferPosition([0, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([2, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([2, 0]);

        editor.setCursorBufferPosition([5, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        return expect(editor.getLastCursor().getBufferPosition()).toEqual([
          2, 0,
        ]);
      });
    });

    return describe('with bookmarks', function () {
      beforeEach(function () {
        editor.setCursorBufferPosition([2, 0]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');

        editor.setSelectedBufferRanges([
          [
            [8, 4],
            [10, 0],
          ],
        ]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');

        editor.setCursorBufferPosition([5, 0]);
        return atom.commands.dispatch(
          editorElement,
          'bookmarks:toggle-bookmark',
        );
      });

      it('jump-to-next-bookmark finds next bookmark', function () {
        editor.setCursorBufferPosition([0, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([2, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([5, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        expect(editor.getLastCursor().getMarker().getBufferRange()).toEqual([
          [8, 4],
          [10, 0],
        ]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([2, 0]);

        editor.setCursorBufferPosition([11, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-next-bookmark',
        );
        return expect(editor.getLastCursor().getBufferPosition()).toEqual([
          2, 0,
        ]);
      });

      return it('jump-to-previous-bookmark finds previous bookmark', function () {
        editor.setCursorBufferPosition([0, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        expect(editor.getLastCursor().getMarker().getBufferRange()).toEqual([
          [8, 4],
          [10, 0],
        ]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([5, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        expect(editor.getLastCursor().getBufferPosition()).toEqual([2, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        expect(editor.getLastCursor().getMarker().getBufferRange()).toEqual([
          [8, 4],
          [10, 0],
        ]);

        editor.setCursorBufferPosition([11, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:jump-to-previous-bookmark',
        );
        return expect(
          editor.getLastCursor().getMarker().getBufferRange(),
        ).toEqual([
          [8, 4],
          [10, 0],
        ]);
      });
    });
  });

  describe('when inserting text next to the bookmark', function () {
    beforeEach(function () {
      editor.setSelectedBufferRanges([
        [
          [3, 10],
          [3, 25],
        ],
      ]);
      expect(bookmarkedRangesForEditor(editor).length).toBe(0);

      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      return expect(bookmarkedRangesForEditor(editor).length).toBe(1);
    });

    it('moves the bookmarked range forward when typing in the start', function () {
      editor.setCursorBufferPosition([3, 10]);
      editor.insertText('Hello');
      editor.setCursorBufferPosition([0, 0]);

      atom.commands.dispatch(editorElement, 'bookmarks:jump-to-next-bookmark');
      return expect(
        editor.getLastCursor().getMarker().getBufferRange(),
      ).toEqual([
        [3, 15],
        [3, 30],
      ]);
    });

    return it('doesnt extend the bookmarked range when typing in the end', function () {
      editor.setCursorBufferPosition([3, 25]);
      editor.insertText('Hello');
      editor.setCursorBufferPosition([0, 0]);

      atom.commands.dispatch(editorElement, 'bookmarks:jump-to-next-bookmark');
      return expect(
        editor.getLastCursor().getMarker().getBufferRange(),
      ).toEqual([
        [3, 10],
        [3, 25],
      ]);
    });
  });

  describe('browsing bookmarks', function () {
    it('displays a select list of all bookmarks', function () {
      editor.setCursorBufferPosition([0]);
      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      editor.setCursorBufferPosition([2]);
      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      editor.setCursorBufferPosition([4]);
      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');

      atom.commands.dispatch(workspaceElement, 'bookmarks:view-all');

      waitsFor(() => workspaceElement.querySelector('.bookmarks-view'));

      return runs(function () {
        bookmarks = workspaceElement.querySelectorAll('.bookmark');
        expect(bookmarks.length).toBe(3);
        expect(bookmarks[0].querySelector('.primary-line').textContent).toBe(
          'sample.js:1',
        );
        expect(bookmarks[0].querySelector('.secondary-line').textContent).toBe(
          'var quicksort = function () {',
        );
        expect(bookmarks[1].querySelector('.primary-line').textContent).toBe(
          'sample.js:3',
        );
        expect(bookmarks[1].querySelector('.secondary-line').textContent).toBe(
          'if (items.length <= 1) return items;',
        );
        expect(bookmarks[2].querySelector('.primary-line').textContent).toBe(
          'sample.js:5',
        );
        return expect(
          bookmarks[2].querySelector('.secondary-line').textContent,
        ).toBe('while(items.length > 0) {');
      });
    });

    return describe('when a bookmark is selected', function () {
      let [editor2, editorElement2] = Array.from([]);

      beforeEach(() =>
        waitsForPromise(() =>
          atom.workspace.open('sample.coffee').then(function (e) {
            editor2 = e;
            return (editorElement2 = atom.views.getView(editor2));
          }),
        ),
      );

      it('sets the cursor to the location of the bookmark and activates the right editor', function () {
        editor.setCursorBufferPosition([8]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        editor.setCursorBufferPosition([0]);

        atom.workspace.paneForItem(editor2).activateItem(editor2);
        atom.commands.dispatch(workspaceElement, 'bookmarks:view-all');

        waitsFor(() => workspaceElement.querySelector('.bookmarks-view'));

        runs(() => workspaceElement.querySelector('.bookmark').click());

        waitsFor(() => editor.getCursorBufferPosition().isEqual([8, 0]));

        return runs(() =>
          expect(atom.workspace.getActiveTextEditor()).toEqual(editor),
        );
      });

      return it('searches for the bookmark among all panes and editors', function () {
        editor.setCursorBufferPosition([8]);
        atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
        editor.setCursorBufferPosition([0]);

        atom.workspace.paneForItem(editor2).activateItem(editor2);
        const pane1 = atom.workspace.getActivePane();
        pane1.splitRight();
        expect(atom.workspace.getActivePane()).not.toEqual(pane1);

        atom.commands.dispatch(workspaceElement, 'bookmarks:view-all');
        let bookmarkElement = null;

        waitsFor(
          () =>
            (bookmarkElement = workspaceElement.querySelector(
              '.bookmarks-view .bookmark',
            )),
        );

        runs(() => atom.commands.dispatch(bookmarkElement, 'core:confirm'));

        waitsFor(() => atom.workspace.getActivePane() === pane1);

        return runs(function () {
          expect(atom.workspace.getActiveTextEditor()).toEqual(editor);
          return expect(editor.getCursorBufferPosition()).toEqual([8, 0]);
        });
      });
    });
  });

  describe('serializing/deserializing bookmarks', function () {
    let [editor2, editorElement2] = Array.from([]);

    beforeEach(() =>
      waitsForPromise(() =>
        atom.workspace.open('sample.coffee').then(function (e) {
          editor2 = e;
          return (editorElement2 = atom.views.getView(editor2));
        }),
      ),
    );

    return it('restores bookmarks on all the previously open editors', function () {
      editor.setCursorScreenPosition([1, 2]);
      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      editor2.setCursorScreenPosition([4, 5]);
      atom.commands.dispatch(editorElement2, 'bookmarks:toggle-bookmark');

      expect(bookmarkedRangesForEditor(editor)).toEqual([
        [
          [1, 2],
          [1, 2],
        ],
      ]);
      expect(bookmarkedRangesForEditor(editor2)).toEqual([
        [
          [4, 5],
          [4, 5],
        ],
      ]);

      const state = bookmarks.serialize();
      bookmarks.deactivate();
      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      atom.commands.dispatch(editorElement2, 'bookmarks:toggle-bookmark');

      // toggling the bookmark has no effect when the package is deactivated.
      expect(bookmarkedRangesForEditor(editor)).toEqual([]);
      expect(bookmarkedRangesForEditor(editor2)).toEqual([]);

      bookmarks.activate(state);

      expect(bookmarkedRangesForEditor(editor)).toEqual([
        [
          [1, 2],
          [1, 2],
        ],
      ]);
      expect(bookmarkedRangesForEditor(editor2)).toEqual([
        [
          [4, 5],
          [4, 5],
        ],
      ]);

      atom.commands.dispatch(editorElement, 'bookmarks:toggle-bookmark');
      atom.commands.dispatch(editorElement2, 'bookmarks:toggle-bookmark');

      expect(bookmarkedRangesForEditor(editor)).toEqual([]);
      return expect(bookmarkedRangesForEditor(editor2)).toEqual([]);
    });
  });

  return describe('selecting bookmarks', function () {
    it('doesnt die when no bookmarks', function () {
      editor.setCursorBufferPosition([5, 10]);

      atom.commands.dispatch(
        editorElement,
        'bookmarks:select-to-next-bookmark',
      );
      expect(editor.getLastCursor().getBufferPosition()).toEqual([5, 10]);
      expect(atom.beep.callCount).toBe(1);

      atom.commands.dispatch(
        editorElement,
        'bookmarks:select-to-previous-bookmark',
      );
      expect(editor.getLastCursor().getBufferPosition()).toEqual([5, 10]);
      return expect(atom.beep.callCount).toBe(2);
    });

    return describe('with one bookmark', function () {
      beforeEach(function () {
        editor.setCursorBufferPosition([2, 0]);
        return atom.commands.dispatch(
          editorElement,
          'bookmarks:toggle-bookmark',
        );
      });

      it('select-to-next-bookmark selects to the right place', function () {
        editor.setCursorBufferPosition([0, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:select-to-next-bookmark',
        );
        return expect(editor.getSelectedBufferRange()).toEqual([
          [0, 0],
          [2, 0],
        ]);
      });

      it('select-to-next-bookmark selects to the only bookmark', function () {
        editor.setCursorBufferPosition([4, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:select-to-next-bookmark',
        );
        return expect(editor.getSelectedBufferRange()).toEqual([
          [4, 0],
          [2, 0],
        ]);
      });

      it('select-to-previous-bookmark selects to the right place', function () {
        editor.setCursorBufferPosition([4, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:select-to-previous-bookmark',
        );
        return expect(editor.getSelectedBufferRange()).toEqual([
          [4, 0],
          [2, 0],
        ]);
      });

      return it('select-to-previous-bookmark selects to the only bookmark', function () {
        editor.setCursorBufferPosition([0, 0]);

        atom.commands.dispatch(
          editorElement,
          'bookmarks:select-to-previous-bookmark',
        );
        return expect(editor.getSelectedBufferRange()).toEqual([
          [0, 0],
          [2, 0],
        ]);
      });
    });
  });
});
