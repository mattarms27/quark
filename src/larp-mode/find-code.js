const fs = require('fs');
const path = require('path');

const MAX_FILES = 5000;
const MIN_SIZE = 300;
const MAX_SIZE = 60 * 1000;
const BORING_FOLDERS = new Set([
  'build',
  'dist',
  'node_modules',
  'out',
  'release',
  'target',
  'vendor',
]);
const BORING_LANGUAGES =
  /^source\.(gfm|json|yaml|toml|ini|git-config|plist|diff)\b/;

// Resolves with the path of some source file in the project, or undefined.
//
// * `folders` An {Array} of paths.
// * `seen` A {Set} of paths to leave out.
module.exports = async function findCode(folders, seen) {
  const files = [];
  const queue = [...folders];
  while (queue.length > 0 && files.length < MAX_FILES) {
    const folder = queue.shift();
    let entries = [];
    try {
      entries = await fs.promises.readdir(folder, { withFileTypes: true });
    } catch {}

    for (const entry of entries) {
      const entryPath = path.join(folder, entry.name);
      if (entry.name.startsWith('.') || isIgnored(entryPath)) continue;
      if (entry.isDirectory()) {
        if (!BORING_FOLDERS.has(entry.name)) queue.push(entryPath);
      } else if (entry.isFile() && !seen.has(entryPath)) {
        files.push(entryPath);
      }
    }
  }

  while (files.length > 0) {
    const index = Math.floor(Math.random() * files.length);
    const [filePath] = files.splice(index, 1);
    if (isCode(filePath) && (await hasGoodSize(filePath))) return filePath;
  }
};

function isIgnored(filePath) {
  return atom.project
    .getRepositories()
    .some((repository) => repository && repository.isPathIgnored(filePath));
}

function isCode(filePath) {
  if (/\.min\./.test(filePath)) return false;
  const { scopeName } = atom.grammars.selectGrammar(filePath, '');
  return /^source\./.test(scopeName) && !BORING_LANGUAGES.test(scopeName);
}

async function hasGoodSize(filePath) {
  try {
    const { size } = await fs.promises.stat(filePath);
    return size >= MIN_SIZE && size <= MAX_SIZE;
  } catch {
    return false;
  }
}
