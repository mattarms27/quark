const fs = require('fs');
const os = require('os');
const path = require('path');
const LiveEdits = require('../lib/live-edits');
const { until } = require('./helpers');

describe('LiveEdits', () => {
  let directory, file, liveEdits, editor, buffer, versions;

  const oldText = 'one\ntwo\nthree\nfour\nfive\n';
  const newText = 'one\nzwei\nand something new\nthree\nfive\nsix 😀\r\n';

  // Change the file and wait until the editor has begun to show it.
  const change = async (text) => {
    fs.writeFileSync(file, text);
    return liveEdits.refresh(file);
  };
  const isReplaying = () => liveEdits.replays.has(buffer);

  beforeEach(async () => {
    jasmine.useRealClock();
    // The window that runs the specs is not visible.
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: false,
    });
    atom.config.set('agent-sidecar-chat.animateEdits', true);
    atom.config.set('agent-sidecar-chat.followEdits', true);

    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'edits-')),
    );
    file = path.join(directory, 'file.txt');
    fs.writeFileSync(file, oldText);
    jasmine.attachToDOM(atom.workspace.getElement());
    editor = await atom.workspace.open(file);
    buffer = editor.getBuffer();
    versions = [];
    buffer.onDidChangeText(() => versions.push(buffer.getText()));

    liveEdits = new LiveEdits();
    liveEdits.start();
  });

  afterEach(() => {
    liveEdits.destroy();
    delete document.hidden;
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('types out the change and ends with what is on disk', async () => {
    expect(await change(newText)).toBe(true);
    expect(isReplaying()).toBe(true);
    // It starts from the old text, before anything is drawn.
    expect(buffer.getText()).toBe(oldText);

    await until('it is done', () => !isReplaying());
    expect(buffer.getText()).toBe(newText);
    expect(buffer.isModified()).toBe(false);
    expect(new Set(versions).size).toBeGreaterThan(4);
    expect(fs.readFileSync(file, 'utf8')).toBe(newText);
  });

  it('can be undone at once', async () => {
    await change(newText);
    await until('it is done', () => !isReplaying());
    editor.undo();
    expect(buffer.getText()).toBe(oldText);
    editor.redo();
    expect(buffer.getText()).toBe(newText);
  });

  it('shows many separate changes in the right places', async () => {
    const lines = Array.from(
      { length: 200 },
      (_, i) => `line ${i} of the file`,
    );
    await change(lines.join('\n'));
    liveEdits.complete(buffer);
    const changed = lines.flatMap((line, i) => {
      if (i % 17 === 0) return [];
      if (i % 13 === 0) return [line, `inserted after ${i}`];
      return i % 7 === 0 ? [line.replace('file', 'document')] : [line];
    });
    await change(changed.join('\n'));
    expect(isReplaying()).toBe(true);
    await until('it is done', () => !isReplaying());
    expect(buffer.getText()).toBe(changed.join('\n'));
    expect(buffer.isModified()).toBe(false);
  });

  it('never saves text that is only half typed', async () => {
    await change(newText);
    await until('it has begun', () => versions.length > 3);
    expect(isReplaying()).toBe(true);
    await editor.save();
    expect(isReplaying()).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe(newText);
  });

  it('completes the change when the user begins to type', async () => {
    await change(newText);
    expect(isReplaying()).toBe(true);
    editor.setCursorBufferPosition([0, 0]);
    editor.insertText('X');
    expect(isReplaying()).toBe(false);
    expect(buffer.getText()).toBe(`X${newText}`);
    editor.undo();
    expect(buffer.getText()).toBe(newText);
    editor.undo();
    expect(buffer.getText()).toBe(oldText);
  });

  it('completes the change when a command is used in the editor', async () => {
    await change(newText);
    atom.commands.dispatch(editor.getElement(), 'core:move-down');
    expect(isReplaying()).toBe(false);
    expect(buffer.getText()).toBe(newText);
  });

  it('keeps what something else changes in the meantime', async () => {
    await change(newText);
    buffer.insert([0, 0], 'other\n');
    await until('it is done', () => !isReplaying());
    expect(buffer.getText()).toBe(`other\n${newText}`);
  });

  it('continues with the next change if one follows quickly', async () => {
    await change(newText);
    expect(isReplaying()).toBe(true);
    await change('something else\n');
    await until('it is done', () => !isReplaying());
    expect(buffer.getText()).toBe('something else\n');
    expect(buffer.isModified()).toBe(false);
  });

  it('notices changes by itself', async () => {
    fs.writeFileSync(file, newText);
    await until('it has begun', isReplaying);
    await until('it is done', () => !isReplaying());
    expect(buffer.getText()).toBe(newText);
  });

  it('leaves files with unsaved changes alone', async () => {
    editor.insertText('mine ');
    expect(await change(newText)).toBe(false);
    expect(buffer.getText()).toBe(`mine ${oldText}`);
  });

  it('shows the change at once when nothing is to be replayed', async () => {
    atom.config.set('agent-sidecar-chat.animateEdits', false);
    await change(newText);
    expect(isReplaying()).toBe(false);
    expect(buffer.getText()).toBe(newText);

    atom.config.set('agent-sidecar-chat.animateEdits', true);
    await atom.workspace.open();
    await change(oldText);
    expect(isReplaying()).toBe(false);
    expect(buffer.getText()).toBe(oldText);
  });

  it('does not touch files that are not open', async () => {
    expect(await liveEdits.refresh(path.join(directory, 'other.txt'))).toBe(
      true,
    );
  });
});
