const { CompositeDisposable, Disposable } = require('atom');

// Changes with less than this many characters between them are replayed as one,
// because the smallest difference between two texts is often made of fragments.
const MERGE_DISTANCE = 20;
// Larger changes are shown at once.
const MAXIMUM_LENGTH = 20000;
const MINIMUM_DURATION = 250;
const MAXIMUM_DURATION = 2000;
const CHARACTERS_PER_SECOND = 300;
const FADE_DURATION = 1500;

// Replays changes that are made to open files on disk, as if somebody typed them
// very fast.
//
// The editor reloads a file when it has changed on disk. Right after that, this
// puts back the previous text and works its way to the new one. Whatever could
// observe or save the text in between completes the replay first.
module.exports = class LiveEdits {
  constructor() {
    this.active = false;
    this.replays = new Map();
    this.subscriptions = new CompositeDisposable();
    this.subscriptions.add(
      atom.project.observeBuffers((buffer) => this.watch(buffer)),
      atom.commands.onWillDispatch(({ target }) => {
        const element = target.closest && target.closest('atom-text-editor');
        if (element) this.complete(element.getModel().getBuffer());
      }),
      new Disposable(() => {
        clearTimeout(this.timer);
        for (const replay of this.replays.values()) replay.complete();
      }),
    );
  }

  destroy() {
    this.subscriptions.dispose();
  }

  // Changes are only replayed between {::start} and {::stop}.
  start() {
    clearTimeout(this.timer);
    this.active = true;
  }

  stop() {
    clearTimeout(this.timer);
    // The editor takes a moment to notice the last change.
    this.timer = setTimeout(() => {
      this.active = false;
    }, 2000);
  }

  // Load a file that has changed, without waiting for the editor to notice.
  //
  // Returns whether the open file, if any, could be updated. It isn't if it has
  // unsaved changes.
  async refresh(filePath) {
    const buffer = atom.project
      .getBuffers()
      .find((buffer) => buffer.getPath() === filePath);
    if (!buffer) return true;

    this.complete(buffer);
    if (buffer.isModified()) return false;
    await buffer.reload();
    return true;
  }

  complete(buffer) {
    const replay = this.replays.get(buffer);
    if (replay) replay.complete();
  }

  watch(buffer) {
    let changes = null;
    const subscriptions = new CompositeDisposable(
      buffer.onWillReload(() => {
        // The text is about to be replaced, so there is nothing to complete.
        const replay = this.replays.get(buffer);
        if (replay) replay.cancel();
        changes = [];
      }),
      buffer.onDidChangeText((event) => {
        if (changes) changes.push(...event.changes);
      }),
      buffer.onDidReload(() => {
        const reloaded = changes;
        changes = null;
        if (reloaded && reloaded.length > 0) this.replay(buffer, reloaded);
      }),
      buffer.onWillSave(() => this.complete(buffer)),
      buffer.onDidConflict(() => {
        // It changed again during a replay.
        if (!this.replays.has(buffer)) return;
        this.complete(buffer);
        if (!buffer.isModified()) buffer.reload();
      }),
      buffer.onDidDestroy(() => {
        const replay = this.replays.get(buffer);
        if (replay) replay.cancel();
        subscriptions.dispose();
        this.subscriptions.remove(subscriptions);
      }),
    );
    this.subscriptions.add(subscriptions);
  }

  replay(buffer, changes) {
    if (!this.active || !atom.config.get('agent-sidecar-chat.animateEdits')) {
      return;
    }
    const editors = getVisibleEditors(buffer);
    if (
      editors.length === 0 ||
      getLength(changes) > MAXIMUM_LENGTH ||
      document.hidden
    ) {
      return;
    }

    const replay = new Replay(
      buffer,
      editors,
      mergeChanges(buffer, changes),
      () => this.replays.delete(buffer),
    );
    this.replays.set(buffer, replay);
    replay.start();
  }
};

class Replay {
  constructor(buffer, editors, changes, onDone) {
    this.buffer = buffer;
    this.editors = editors;
    this.changes = changes;
    this.onDone = onDone;
    this.length = getLength(changes);
    this.duration = Math.min(
      MAXIMUM_DURATION,
      Math.max(MINIMUM_DURATION, (this.length / CHARACTERS_PER_SECOND) * 1000),
    );
    this.subscriptions = new CompositeDisposable(
      ...editors.map((editor) =>
        editor.onWillInsertText(() => this.complete()),
      ),
      ...editors.map((editor) => editor.onDidDestroy(() => this.complete())),
    );
  }

  start() {
    // Put back the old text, from the end so that the positions stay valid.
    this.edit(() => {
      for (const change of [...this.changes].reverse()) {
        this.replace(change.newRange, change.oldText);
      }
    });

    // Markers follow the text, also if something else changes it.
    this.layer = this.buffer.addMarkerLayer();
    for (const change of this.changes) {
      change.marker = this.layer.markRange(change.oldRange, {
        invalidate: 'never',
      });
      change.remaining = change.oldText.length;
      change.typed = 0;
    }
    this.index = 0;
    this.done = 0;
    this.shownIndex = null;

    this.decorations = [];
    for (const change of this.changes) this.decorate(change);
    this.startedAt = performance.now();
    this.scheduleFrame();
  }

  scheduleFrame() {
    this.frame = requestAnimationFrame(() => {
      const elapsed = performance.now() - this.startedAt;
      const target = Math.ceil(
        this.length * Math.min(1, elapsed / this.duration),
      );
      this.edit(() => this.advance(target - this.done));
      if (this.index >= this.changes.length) {
        this.finish();
      } else {
        this.showPosition();
        this.scheduleFrame();
      }
    });
  }

  // Delete and type `count` characters.
  advance(count) {
    while (this.index < this.changes.length) {
      const change = this.changes[this.index];
      if (change.remaining > 0) {
        if (count <= 0) return;
        const end = previousBoundary(
          change.oldText,
          change.remaining - Math.min(count, change.remaining),
        );
        const deleted = change.remaining - end;
        const range = change.marker.getRange();
        const kept = traverse(range.start, change.oldText.slice(0, end));
        this.replace([kept, range.end], '');
        change.remaining = end;
        this.done += deleted;
        count -= deleted;
      } else if (change.typed < change.newText.length) {
        if (count <= 0) return;
        const end = nextBoundary(change.newText, change.typed + count);
        const text = change.newText.slice(change.typed, end);
        const { end: position } = change.marker.getRange();
        this.replace([position, position], text);
        change.typed = end;
        this.done += text.length;
        count -= text.length;
      } else {
        this.index++;
      }
    }
  }

  complete() {
    if (this.ended) return;
    this.edit(() => {
      for (const change of this.changes.slice(this.index)) {
        this.replace(change.marker.getRange(), change.newText);
      }
    });
    this.finish();
  }

  finish() {
    this.end();
    this.setClass('agent-edit agent-edit-done');
    this.fadeTimer = setTimeout(() => this.removeDecorations(), FADE_DURATION);
  }

  // Stop without changing the text.
  cancel() {
    if (this.ended) return;
    this.end();
    this.removeDecorations();
  }

  end() {
    this.ended = true;
    cancelAnimationFrame(this.frame);
    this.subscriptions.dispose();
    this.layer.destroy();
    this.onDone();
  }

  edit(callback) {
    this.buffer.transact(callback);
    // Make this a part of the change that is being replayed, so that a single
    // undo reverts it.
    this.buffer.groupLastChanges();
  }

  replace(range, text) {
    this.buffer.setTextInRange(range, text, { normalizeLineEndings: false });
  }

  decorate(change) {
    for (const editor of this.editors) {
      const marker = editor.markBufferRange(change.marker.getRange(), {
        invalidate: 'never',
      });
      const decoration = editor.decorateMarker(marker, {
        type: 'highlight',
        class: 'agent-edit',
      });
      this.decorations.push({ change, marker, decoration });
    }
  }

  removeDecorations() {
    for (const { marker } of this.decorations) marker.destroy();
    this.decorations = [];
  }

  setClass(className, change) {
    for (const { decoration, change: other } of this.decorations) {
      if (change && other !== change) continue;
      decoration.setProperties({ type: 'highlight', class: className });
    }
  }

  // Mark the position that is being typed at, and keep it on the screen.
  showPosition() {
    if (this.shownIndex !== this.index) {
      this.shownIndex = this.index;
      this.setClass('agent-edit');
      this.setClass('agent-edit agent-edit-active', this.changes[this.index]);
    }
    if (!atom.config.get('agent-sidecar-chat.followEdits')) return;
    const { end } = this.changes[this.index].marker.getRange();
    for (const editor of this.editors) {
      const { row } = editor.screenPositionForBufferPosition(end);
      if (
        row < editor.getFirstVisibleScreenRow() ||
        row >= editor.getLastVisibleScreenRow() - 1
      ) {
        editor.scrollToBufferPosition(end, { center: true });
      }
    }
  }
}

function getLength(changes) {
  return changes.reduce(
    (sum, { oldText, newText }) => sum + oldText.length + newText.length,
    0,
  );
}

function getVisibleEditors(buffer) {
  return atom.workspace
    .getCenter()
    .getPanes()
    .map((pane) => pane.getActiveItem())
    .filter((item) => atom.workspace.isTextEditor(item))
    .filter((editor) => editor.getBuffer() === buffer);
}

function mergeChanges(buffer, changes) {
  const result = [];
  for (const { oldRange, newRange, oldText, newText } of changes) {
    const change = { oldRange, newRange, oldText, newText };
    const previous = result[result.length - 1];
    const between = previous
      ? buffer.getTextInRange([previous.newRange.end, newRange.start])
      : '';
    if (previous && between.length < MERGE_DISTANCE) {
      previous.oldText += between + oldText;
      previous.newText += between + newText;
      previous.oldRange = previous.oldRange.union(oldRange);
      previous.newRange = previous.newRange.union(newRange);
    } else {
      result.push(change);
    }
  }
  return result;
}

function traverse(start, text) {
  const lines = text.split('\n');
  const last = lines[lines.length - 1].length;
  return lines.length === 1
    ? [start.row, start.column + last]
    : [start.row + lines.length - 1, last];
}

// Don't stop inside of a line ending or a character made of two code units.
function isInside(text, index) {
  return (
    index > 0 &&
    index < text.length &&
    ((text[index - 1] === '\r' && text[index] === '\n') ||
      (/[\uD800-\uDBFF]/.test(text[index - 1]) &&
        /[\uDC00-\uDFFF]/.test(text[index])))
  );
}

function previousBoundary(text, index) {
  return isInside(text, index) ? index - 1 : index;
}

function nextBoundary(text, index) {
  return isInside(text, index) ? index + 1 : Math.min(index, text.length);
}
