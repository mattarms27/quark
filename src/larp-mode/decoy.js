const fs = require('fs');
const path = require('path');
const TextBuffer = require('text-buffer');

// An empty editor that looks like it has a file open, and writes the code of that
// file bit by bit. Its text only exists in memory: the buffer doesn't know the path,
// so there is nothing that could change the file.
module.exports = class Decoy {
  // Resolves with undefined if the file isn't text.
  static async open(filePath) {
    let source = '';
    try {
      if (filePath) source = await fs.promises.readFile(filePath, 'utf8');
    } catch (error) {
      // The path of a new file.
      if (error.code !== 'ENOENT') throw error;
    }
    if (source.includes('\0')) return;
    return new Decoy(filePath, source.replace(/\r\n?/g, '\n'));
  }

  constructor(filePath, source) {
    this.path = filePath;
    this.source = source;
    this.position = 0;

    const buffer = new TextBuffer();
    this.editor = atom.textEditors.build({
      buffer,
      autoHeight: false,
      readOnly: true,
    });
    atom.grammars.assignGrammar(
      buffer,
      atom.grammars.selectGrammar(filePath, source),
    );

    Object.assign(this.editor, {
      getPath: () => filePath,
      getURI: () => filePath,
      getTitle: () => (filePath ? path.basename(filePath) : 'untitled'),
      getLongTitle: () => (filePath ? path.basename(filePath) : 'untitled'),
      isModified: () => false,
      shouldPromptToSave: () => false,
      save: () => Promise.resolve(),
      // Without these, panes don't offer to save, split or restore the editor.
      saveAs: undefined,
      copy: undefined,
      serialize: undefined,
    });
  }

  isFinished() {
    return this.position >= this.source.length;
  }

  // Writes about `count` characters, and returns how many it were.
  write(count) {
    const { source, position } = this;
    let end = position;
    for (; count > 0 && end < source.length; count--) {
      if (source[end++] === '\n') {
        // Editors indent the next line for you.
        while (source[end] === ' ' || source[end] === '\t') end++;
      }
    }
    // Keep both halves of an emoji together.
    if (/[\uD800-\uDBFF]/.test(source[end - 1])) end++;

    const buffer = this.editor.getBuffer();
    buffer.insert(buffer.getEndPosition(), source.slice(position, end));
    buffer.clearUndoStack();
    this.editor.setCursorBufferPosition(buffer.getEndPosition());
    this.position = Math.min(end, source.length);
    return this.position - position;
  }
};
