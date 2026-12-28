const fs = require('fs');
const os = require('os');
const path = require('path');
const ChangeTracker = require('../lib/change-tracker');
const { getVisiblePaths, glow } = require('../lib/file-glow');
const { until } = require('./helpers');

describe('Files that an agent has changed', () => {
  let directory, workspaceElement;

  const file = (...names) => path.join(directory, ...names);
  const write = (name, text = '') => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), text);
  };
  const patch = (removed, added) => [
    { lines: [...Array(removed).fill('-x'), ...Array(added).fill('+x')] },
  ];

  beforeEach(() => {
    jasmine.useRealClock();
    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'changes-')),
    );
    workspaceElement = atom.workspace.getElement();
    workspaceElement.style.width = '1000px';
    workspaceElement.style.height = '700px';
    jasmine.attachToDOM(workspaceElement);
  });

  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  describe('ChangeTracker', () => {
    let tracker;
    const command = (status) =>
      tracker.itemDidChange({ id: 1, type: 'tool', name: 'Bash', status });
    const report = (action, name) =>
      tracker.filesDidChange([{ action, path: file(name) }]);
    const finish = async () =>
      (await tracker.finish()).map(({ path: file, ...change }) => ({
        ...change,
        name: path.relative(directory, file),
      }));

    beforeEach(() => {
      atom.project.setPaths([directory]);
      tracker = new ChangeTracker();
      tracker.start([]);
    });

    afterEach(() => tracker.destroy());

    it('compares the lines of all edits of a file', async () => {
      write('a');
      write('b');
      write('c');
      tracker.didEditFile(file('a'), { patch: patch(3, 1), input: {} });
      tracker.didEditFile(file('a'), { patch: patch(0, 5), input: {} });
      tracker.didEditFile(file('b'), { patch: patch(3, 1), input: {} });
      tracker.didEditFile(file('c'), { patch: patch(2, 2), input: {} });
      expect(await finish()).toEqual([
        { name: 'a', isDeleted: false, isShrunk: false },
        { name: 'b', isDeleted: false, isShrunk: true },
        { name: 'c', isDeleted: false, isShrunk: false },
      ]);
    });

    it('keeps the files of one edit apart', async () => {
      write('a');
      write('b');
      const [removal] = patch(5, 0);
      const [addition] = patch(0, 2);
      const item = {
        input: {},
        patch: [
          { ...removal, title: file('a') },
          { ...addition, title: file('b') },
          addition,
        ],
      };
      tracker.didEditFile(file('a'), item);
      tracker.didEditFile(file('b'), item);
      expect((await finish()).map(({ isShrunk }) => isShrunk)).toEqual([
        true,
        false,
      ]);
    });

    it('notices what commands do, but only while they run', async () => {
      write('before');
      write('during');
      // The real changes are reported as well.
      await new Promise((resolve) => setTimeout(resolve, 800));
      report('modified', 'before');
      command('running');
      report('modified', 'during');
      report('deleted', 'gone');
      command('done');
      expect(await finish()).toEqual([
        { name: 'during', isDeleted: false, isShrunk: false },
        { name: 'gone', isDeleted: true, isShrunk: false },
      ]);
    });

    it('leaves out temporary and ignored files, and what the user saves', async () => {
      write('mine');
      write('node_modules/x');
      write('.git/x');
      write('folder/x');
      const editor = await atom.workspace.open(file('mine'));
      command('running');
      editor.setText('changed');
      await editor.save();
      report('modified', 'mine');
      report('created', 'temporary');
      report('deleted', 'temporary');
      report('modified', 'node_modules/x');
      report('modified', '.git/x');
      report('modified', 'folder');
      expect(await finish()).toEqual([]);
    });

    it('knows that a file existed if it could be seen', async () => {
      tracker.start([file('recent')]);
      command('running');
      report('created', 'recent');
      report('deleted', 'recent');
      expect(await finish()).toEqual([
        { name: 'recent', isDeleted: true, isShrunk: false },
      ]);
    });

    it('starts again with every message', async () => {
      write('a');
      tracker.didEditFile(file('a'), { patch: patch(0, 1), input: {} });
      expect((await finish()).length).toBe(1);
      tracker.start([]);
      expect(await finish()).toEqual([]);
    });
  });

  describe('in the tree', () => {
    let treeView;

    const rows = () => [
      ...workspaceElement.querySelectorAll('.tree-view .agent-file-glow'),
    ];
    // What glows, and in which color.
    const glowing = () =>
      Object.fromEntries(
        rows().map((element) => [
          path.relative(directory, element.parentElement.getPath()),
          element.classList.contains('removed') ? 'red' : 'green',
        ]),
      );
    const change = (name, options) => ({
      path: file(name),
      isDeleted: false,
      isShrunk: false,
      ...options,
    });
    // The names in the order in which they are shown.
    const shownNames = (folder) =>
      [...folder.entries.children]
        .sort((a, b) => a.style.order - b.style.order)
        .map((row) => path.basename(row.getPath()));

    beforeEach(async () => {
      for (const name of ['b.txt', 'd.txt', 'f.txt', 'closed/x', 'open/x']) {
        write(name);
      }
      atom.project.setPaths([directory]);
      const { mainModule } = await atom.packages.activatePackage('tree-view');
      await mainModule.treeViewOpenPromise;
      treeView = mainModule.provideTreeView();
      treeView.entryForPath(file('open')).expand();
      await until('the files are shown', () =>
        getVisiblePaths().includes(file('open', 'x')),
      );
    });

    afterEach(() => atom.packages.deactivatePackage('tree-view'));

    it('makes them glow for a moment', async () => {
      await glow(treeView, [
        change('b.txt'),
        change('d.txt', { isShrunk: true }),
        change('open/x'),
      ]);
      expect(glowing()).toEqual({
        'b.txt': 'green',
        'd.txt': 'red',
        'open/x': 'green',
      });
      await until('it is over', () => rows().length === 0);
      expect(
        workspaceElement.querySelector('.agent-file-glowing'),
      ).not.toExist();
    });

    it('uses the folder if that is closed', async () => {
      await glow(treeView, [change('closed/x'), change('closed/deep/y')]);
      expect(glowing()).toEqual({ closed: 'green' });
      await glow(treeView, [
        change('closed/x'),
        change('closed/y', { isDeleted: true }),
        change('closed/z', { isShrunk: true }),
      ]);
      expect(glowing()).toEqual({ closed: 'red' });
    });

    it('shows deleted files and folders where they were', async () => {
      const root = treeView.entryForPath(directory);
      const names = shownNames(root);
      await glow(treeView, [
        change('gone/x', { isDeleted: true }),
        change('gone/deep/y', { isDeleted: true }),
        change('gone', { isDeleted: true }),
        change('c.txt', { isDeleted: true }),
        change('e.txt', { isDeleted: true }),
        change('z.txt', { isDeleted: true }),
      ]);
      expect(glowing()).toEqual({
        gone: 'red',
        'c.txt': 'red',
        'e.txt': 'red',
        'z.txt': 'red',
      });
      expect(shownNames(root)).toEqual([
        'closed',
        'gone',
        'open',
        'b.txt',
        'c.txt',
        'd.txt',
        'e.txt',
        'f.txt',
        'z.txt',
      ]);
      const ghosts = [...root.querySelectorAll('.agent-file-ghost')];
      expect(ghosts[0].querySelector('.icon-file-directory')).toExist();
      expect(ghosts[1].querySelector('.icon-file-text')).toExist();

      await until('it is over', () => rows().length === 0);
      expect(shownNames(root)).toEqual(names);
      expect(root.querySelector('.agent-file-reordered')).not.toExist();
    });

    it('is as high as the selected state of the theme', async () => {
      const style = atom.styles.addStyleSheet(
        `.tree-view .selected::before { content: ''; position: absolute; height: 17px; }
        .tree-view .project-root.selected::before { height: 31px; }`,
      );
      // Only folders are left next to what was deleted.
      for (const name of ['b.txt', 'd.txt', 'f.txt']) fs.rmSync(file(name));
      await until(
        'they are gone',
        () => !getVisiblePaths().includes(file('f.txt')),
      );
      const root = treeView.entryForPath(directory);
      const selected = workspaceElement.querySelectorAll('.selected').length;
      await glow(treeView, [
        change('b.txt', { isDeleted: true }),
        change('closed/x'),
        change('open/x'),
      ]);
      expect(rows().map((element) => element.style.height)).toEqual([
        '17px',
        '17px',
        '17px',
      ]);
      expect(workspaceElement.querySelectorAll('.selected').length).toBe(
        selected,
      );
      root.collapse();
      await glow(treeView, [change('closed/x')]);
      expect(rows()[0].style.height).toBe('31px');
      style.dispose();
    });

    it('waits for new files to appear', async () => {
      const promise = glow(treeView, [change('new.txt')]);
      expect(glowing()).toEqual({});
      write('new.txt');
      await promise;
      expect(glowing()).toEqual({ 'new.txt': 'green' });
    });

    it('does nothing without a tree, or for files outside of it', async () => {
      await glow(treeView, [{ path: '/elsewhere/x' }]);
      await glow(null, [change('b.txt')]);
      expect(glowing()).toEqual({});
      await atom.packages.deactivatePackage('tree-view');
      await glow(treeView, [change('b.txt')]);
      expect(rows()).toEqual([]);
    });
  });
});
