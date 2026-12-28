const path = require('path');
const h = require('./dom');

const DURATION = 2200; // as in the stylesheet
// How long the tree can take to show what has changed on disk.
const PATIENCE = 1500;

exports.getVisiblePaths = () =>
  [...getTree().querySelectorAll('.entry')].map((entry) => entry.getPath());

// Make files in the tree glow for a moment: green if something was added, and red if
// they were deleted or have become shorter.
//
// * `treeView` The service of the tree view, if there is one.
// * `changes` What {ChangeTracker::finish} returns.
exports.glow = async (treeView, changes) => {
  if (!treeView || changes.length === 0) return;

  const end = Date.now() + PATIENCE;
  let places = changes.map((change) => findPlace(treeView, change));
  while (places.some(({ isPending }) => isPending) && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    places = changes.map((change) => findPlace(treeView, change));
  }

  // A collapsed folder and a deleted one can stand for many files.
  const rows = new Map();
  for (const { key, entry, ghost, isRemoval } of places) {
    if (!key) continue;
    const row = rows.get(key) || { entry, ghost, balance: 0 };
    row.balance += isRemoval ? -1 : 1;
    // Its files say that something was a folder.
    if (ghost && ghost.isFolder) row.ghost = ghost;
    rows.set(key, row);
  }
  for (const { entry, ghost, balance } of rows.values()) {
    const kind = balance < 0 ? 'removed' : 'added';
    if (ghost) {
      showGhost(entry, ghost);
    } else {
      showGlow(entry, kind);
    }
  }
};

// Find out where in the tree to show a change.
function findPlace(treeView, { path: file, isDeleted, isShrunk }) {
  const isRemoval = isDeleted || isShrunk;
  // The service would create a tree if there is none.
  const entry =
    getTree().querySelector('.entry') && treeView.entryForPath(file);
  if (!entry) return {};

  if (entry.isPathEqual(file)) {
    return { key: entry, entry, isRemoval, isPending: isDeleted };
  }
  // It is in a folder whose content can't be seen.
  if (!entry.isExpanded) return { key: entry, entry, isRemoval };
  // It isn't in the tree yet, or never will be.
  if (!isDeleted) return { isPending: true };

  const parts = path.relative(entry.getPath(), file).split(path.sep);
  const ghost = { name: parts[0], isFolder: parts.length > 1 };
  return {
    key: path.join(entry.getPath(), ghost.name),
    entry,
    ghost,
    isRemoval,
  };
}

function showGlow(entry, kind) {
  const glow = h(`div.agent-file-glow.${kind}`);
  glow.style.height = getSelectionHeight(entry);

  const previous = entry.querySelector(':scope > .agent-file-glow');
  if (previous) previous.remove();
  entry.prepend(glow);
  entry.classList.add('agent-file-glowing');
  setTimeout(() => {
    // Another one may have replaced it.
    if (glow.parentElement !== entry) return;
    glow.remove();
    entry.classList.remove('agent-file-glowing');
  }, DURATION);
}

// Bring back the row of something that was deleted, to show that it is gone.
function showGhost(folder, { name, isFolder }) {
  const { entries } = folder;
  const icon = isFolder ? 'file-directory' : 'file-text';
  const row = h(
    'li.list-item.agent-file-ghost.agent-file-glowing',
    null,
    h('div.agent-file-glow.removed'),
    h(`span.name.icon.icon-${icon}`, null, name),
  );
  // What the tree expects from its rows.
  row.getPath = () => path.join(folder.getPath(), name);
  row.isPathEqual = () => false;

  row.ghost = { name, isFolder };

  entries.append(row);
  const height = getSelectionHeight(row);
  row.style.setProperty('--agent-file-height', height);
  row.firstElementChild.style.height = height;
  arrange(entries);

  setTimeout(() => {
    row.remove();
    arrange(entries);
  }, DURATION);
}

// The height of the background that a row has when it is selected. That is up to the
// theme.
function getSelectionHeight(row) {
  const wasSelected = row.classList.contains('selected');
  row.classList.add('selected');
  const { height } = getComputedStyle(row, '::before');
  row.classList.toggle('selected', wasSelected);
  return height.endsWith('px')
    ? height
    : `${(row.querySelector(':scope > .header') || row).offsetHeight}px`;
}

// The tree adds rows by their index, so the ones of deleted files have to be the last
// ones. They only look as if they were between the others.
function arrange(entries) {
  const rows = [...entries.children];
  const ghosts = rows.filter(({ ghost }) => ghost);
  const result = rows.filter(({ ghost }) => !ghost);
  for (const row of ghosts) {
    const index = result.findIndex((other) => isBefore(row.ghost, other));
    result.splice(index < 0 ? result.length : index, 0, row);
  }
  entries.classList.toggle('agent-file-reordered', ghosts.length > 0);
  result.forEach((row, index) => {
    row.style.order = ghosts.length > 0 ? index : '';
  });
}

// Whether a row that is gone was above another one.
function isBefore({ name, isFolder }, other) {
  const isOtherFolder = other.ghost
    ? other.ghost.isFolder
    : other.classList.contains('directory');
  if (
    isFolder !== isOtherFolder &&
    atom.config.get('tree-view.sortFoldersBeforeFiles')
  ) {
    return isFolder;
  }
  const otherName = path.basename(other.getPath());
  return name.localeCompare(otherName, undefined, { numeric: true }) < 0;
}

function getTree() {
  return (
    atom.workspace.getElement().querySelector('.tree-view') ||
    document.createElement('div')
  );
}
