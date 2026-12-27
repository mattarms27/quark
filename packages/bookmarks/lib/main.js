const { CompositeDisposable } = require('atom');

let Bookmarks = null;
const ReactBookmarks = null;
const BookmarksView = require('./bookmarks-view');
let editorsBookmarks = null;
let disposables = null;

module.exports = {
  activate(bookmarksByEditorId) {
    editorsBookmarks = [];
    const watchedEditors = new WeakSet();
    let bookmarksView = null;
    disposables = new CompositeDisposable();

    atom.commands.add('atom-workspace', 'bookmarks:view-all', function () {
      if (bookmarksView == null) {
        bookmarksView = new BookmarksView(editorsBookmarks);
      }
      return bookmarksView.show();
    });

    return atom.workspace.observeTextEditors(function (textEditor) {
      let bookmarks, state;
      if (watchedEditors.has(textEditor)) {
        return;
      }

      if (Bookmarks == null) {
        Bookmarks = require('./bookmarks');
      }
      if ((state = bookmarksByEditorId[textEditor.id])) {
        bookmarks = Bookmarks.deserialize(textEditor, state);
      } else {
        bookmarks = new Bookmarks(textEditor);
      }
      editorsBookmarks.push(bookmarks);
      watchedEditors.add(textEditor);
      return disposables.add(
        textEditor.onDidDestroy(function () {
          const index = editorsBookmarks.indexOf(bookmarks);
          if (index !== -1) {
            editorsBookmarks.splice(index, 1);
          }
          bookmarks.destroy();
          return watchedEditors.delete(textEditor);
        }),
      );
    });
  },

  deactivate() {
    bookmarksView?.destroy();
    for (var bookmarks of editorsBookmarks) {
      bookmarks.deactivate();
    }
    return disposables.dispose();
  },

  serialize() {
    const bookmarksByEditorId = {};
    for (var bookmarks of editorsBookmarks) {
      bookmarksByEditorId[bookmarks.editor.id] = bookmarks.serialize();
    }
    return bookmarksByEditorId;
  },
};
