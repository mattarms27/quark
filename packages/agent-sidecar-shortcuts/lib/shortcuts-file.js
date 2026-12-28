const fs = require('fs');
const path = require('path');

const FILE_NAME = path.join('.quark', 'shortcuts.json');

// The shortcuts of a project, in a file that can be shared and edited by hand.
//
// It is read each time, so that this always has the changes that were made to it by
// something else, such as Git. What this doesn't know about is left alone.
module.exports = class ShortcutsFile {
  constructor(folder) {
    this.path = path.join(folder, FILE_NAME);
  }

  // Returns an {Array} of objects with a `name` and a `command`, or throws an error
  // if the file has a mistake.
  getShortcuts() {
    return this.read().shortcuts;
  }

  add({ name, command }) {
    this.change((shortcuts) => shortcuts.push({ name, command }));
  }

  update(shortcut, { name, command }) {
    this.change((shortcuts) =>
      Object.assign(find(shortcuts, shortcut), { name, command }),
    );
  }

  remove(shortcut) {
    this.change((shortcuts) =>
      shortcuts.splice(shortcuts.indexOf(find(shortcuts, shortcut)), 1),
    );
  }

  change(callback) {
    const content = this.read();
    callback(content.shortcuts);
    fs.mkdirSync(path.dirname(this.path), { recursive: true });
    fs.writeFileSync(this.path, `${JSON.stringify(content, null, 2)}\n`);
  }

  read() {
    let text;
    try {
      text = fs.readFileSync(this.path, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return { shortcuts: [] };
      throw error;
    }

    const content = JSON.parse(text);
    if (!content || !Array.isArray(content.shortcuts)) {
      throw new Error('There is no list of "shortcuts".');
    }
    content.shortcuts.forEach((shortcut, index) => {
      const problem = getProblem(shortcut);
      if (problem) throw new Error(`Shortcut ${index + 1} ${problem}.`);
    });
    return content;
  }
};

function getProblem(shortcut) {
  const isText = (value) => typeof value === 'string' && value.trim() !== '';
  if (!shortcut || !isText(shortcut.name)) return 'has no name';
  if (!isText(shortcut.command)) return 'has no command';
  // These would do something else than being typed. A line break, for example, runs
  // what comes before it.
  if (/\p{Cc}/u.test(shortcut.command)) {
    return 'has a line break or another control character in its command';
  }
  return null;
}

// Find a shortcut that was read earlier.
function find(shortcuts, { name, command }) {
  const shortcut = shortcuts.find(
    (other) => other.name === name && other.command === command,
  );
  if (!shortcut) {
    throw new Error('This shortcut was changed or deleted in the meantime.');
  }
  return shortcut;
}
