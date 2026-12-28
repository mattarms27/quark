const fs = require('fs');
const path = require('path');
const { CompositeDisposable } = require('atom');
const { countChanges } = require('./diff-view');
const { EDIT_TOOLS } = require('./session');

// These don't change files. The ones that edit them say so by themselves, see
// {::didEditFile}. Everything else, like a command, could do anything.
const READING_TOOLS = new Set([
  'Glob',
  'Grep',
  'Read',
  'Skill',
  'TodoWrite',
  'WebFetch',
  'WebSearch',
]);

// The system reports changes a moment after they were made.
const DELAY = 600;
const MAXIMUM_CHANGES = 1000;

// Finds out which files an agent has changed while it was working.
module.exports = class ChangeTracker {
  constructor() {
    this.changes = null;
    this.running = new Set();
    this.lastRunningAt = 0;
    this.saves = new Map();
    this.subscriptions = new CompositeDisposable(
      atom.project.onDidChangeFiles((events) => this.filesDidChange(events)),
      // What the user saves in the meantime isn't a change of the agent.
      atom.project.observeBuffers((buffer) =>
        buffer.onDidSave(({ path }) => this.saves.set(path, Date.now())),
      ),
    );
  }

  destroy() {
    this.subscriptions.dispose();
    this.changes = null;
  }

  // The agent begins to work.
  //
  // * `knownPaths` The files that can be seen in the tree. A file that was created
  //   not long ago can be reported as created again when it is deleted.
  start(knownPaths) {
    this.changes = new Map();
    this.knownPaths = new Set(knownPaths);
    this.running.clear();
    this.saves.clear();
  }

  // The agent is done.
  //
  // Returns a {Promise} for an {Array} of objects with
  // * `path` The path of a file or folder.
  // * `isDeleted` Whether it was deleted.
  // * `isShrunk` Whether more lines were removed from it than added.
  async finish() {
    const { changes } = this;
    if (!changes) return [];
    await new Promise((resolve) => setTimeout(resolve, DELAY));
    // The agent has been sent to work again already.
    if (this.changes === changes) this.changes = null;

    const result = [];
    for (const [file, { existed, isEdited, added, removed }] of changes) {
      const stats = fs.statSync(file, { throwIfNoEntry: false });
      // Something temporary, or a folder in which something else has changed.
      if (stats ? stats.isDirectory() && existed : !existed) continue;
      result.push({
        path: file,
        isDeleted: !stats,
        isShrunk: Boolean(isEdited && removed > added),
      });
    }
    return result;
  }

  // Keep track of whether something is running that could change files.
  itemDidChange({ id, type, name, status }) {
    if (type !== 'tool' || EDIT_TOOLS.has(name) || READING_TOOLS.has(name)) {
      return;
    }
    if (status === 'running') {
      this.running.add(id);
    } else if (this.running.delete(id)) {
      this.lastRunningAt = Date.now();
    }
  }

  didEditFile(file, { patch, input, isNew }) {
    if (!this.changes) return;
    const { added, removed } = countChanges(getHunks(patch, file));
    const change = this.getChange(file, { existed: !isNew });
    change.isEdited = true;
    change.added += added;
    change.removed += removed;
    if (isNew && added === 0 && input.content) {
      change.added += input.content.split('\n').length;
    }
  }

  filesDidChange(events) {
    if (!this.changes) return;
    const isRunning =
      this.running.size > 0 || Date.now() - this.lastRunningAt < DELAY;
    if (!isRunning) return;

    for (const { action, path: file, oldPath } of events) {
      if (this.changes.size >= MAXIMUM_CHANGES) return;
      // Only show where it is now.
      if (action === 'renamed' && oldPath) this.changes.delete(oldPath);
      if (this.isIgnored(file)) continue;
      this.getChange(file, {
        existed: action === 'modified' || action === 'deleted',
      });
    }
  }

  getChange(file, { existed }) {
    let change = this.changes.get(file);
    if (!change) {
      change = {
        existed: existed || this.knownPaths.has(file),
        isEdited: false,
        added: 0,
        removed: 0,
      };
      this.changes.set(file, change);
    }
    return change;
  }

  isIgnored(file) {
    if (Date.now() - (this.saves.get(file) || 0) < DELAY * 2) return true;

    const [root, relative] = atom.project.relativizePath(file);
    if (!root || !relative) return true;
    const ignoredNames = [
      'node_modules',
      ...atom.config.get('core.ignoredNames'),
    ];
    if (relative.split(path.sep).some((name) => ignoredNames.includes(name))) {
      return true;
    }
    return atom.project
      .getRepositories()
      .some((repository) => repository && repository.isPathIgnored(file));
  }
};

// The part of a change that is about one of its files. If there are more, the first
// hunk of each has the path as its title.
function getHunks(patch, file) {
  if (!patch || !patch.some(({ title }) => title)) return patch;
  let title;
  return patch.filter((hunk) => {
    title = hunk.title || title;
    return title === file;
  });
}
