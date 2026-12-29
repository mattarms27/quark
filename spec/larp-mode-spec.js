const fs = require('fs');
const path = require('path');
const temp = require('temp');
const { LarpMode } = require('../src/larp-mode');
const Camera = require('../src/larp-mode/camera');
const {
  keysToText,
  layOutKeys,
  summarize,
} = require('../src/larp-mode/report');

const CODE = 'function add(a, b) {\n\treturn a + b; // 🎉\n}\n';

describe('LARP mode', () => {
  let directory, filePath, larpMode;

  beforeEach(() => {
    directory = fs.realpathSync(temp.mkdirSync('larp-mode'));
    filePath = path.join(directory, 'add.js');
    fs.writeFileSync(filePath, CODE);
    atom.project.setPaths([]);
    jasmine.attachToDOM(atom.views.getView(atom.workspace));

    spyOn(Camera, 'requestAccess').andReturn(Promise.resolve(true));
    spyOn(Camera.prototype, 'start');
    spyOn(Camera.prototype, 'stop').andReturn([null, null, null]);
    larpMode = new LarpMode();
    larpMode.start();
  });

  afterEach(() => {
    larpMode.destroy();
    fs.rmSync(directory, { recursive: true });
  });

  const press = (key, target = document.activeElement, options) => {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...options,
    });
    target.dispatchEvent(event);
    return event;
  };
  const getButton = (label) =>
    [...document.querySelectorAll('.larp-mode-buttons button')].find(
      (button) => button.textContent === label,
    );
  const mashUntilFinished = (editor) => {
    const decoy = larpMode.decoys.get(editor);
    for (let i = 0; i < 100 && !decoy.isFinished(); i++) press('x');
  };

  it('writes the code of the open file, whatever the user types', async () => {
    getButton('No photos').click();
    const editor = await atom.workspace.open(filePath);
    expect(editor.getText()).toBe('');
    expect(editor.getPath()).toBe(filePath);

    press('q');
    const { length } = editor.getText();
    expect(length).toBeGreaterThan(0);
    expect(CODE.startsWith(editor.getText())).toBe(true);
    press('Backspace');
    expect(editor.getText().length).toBeGreaterThan(length);

    mashUntilFinished(editor);
    expect(editor.getText()).toBe(CODE);
  });

  it('never changes the file', async () => {
    getButton('No photos').click();
    const editor = await atom.workspace.open(filePath);
    press('q');

    const pane = atom.workspace.getActivePane();
    spyOn(atom.applicationDelegate, 'showSaveDialog');
    await pane.saveActiveItem();
    await pane.saveActiveItemAs();
    await atom.workspace.replace(/add/g, 'subtract', [filePath], () => {});
    expect(atom.applicationDelegate.showSaveDialog).not.toHaveBeenCalled();
    expect(editor.getBuffer().getPath()).toBeUndefined();
    expect(editor.shouldPromptToSave()).toBe(false);
    expect(fs.readFileSync(filePath, 'utf8')).toBe(CODE);
  });

  it('blocks commands that change files', () => {
    const element = atom.views.getView(atom.workspace);
    const remove = jasmine.createSpy('remove');
    atom.commands.add(element, 'tree-view:remove', remove);
    atom.commands.dispatch(element, 'tree-view:remove');
    expect(remove).not.toHaveBeenCalled();
  });

  it('continues with another file of the project', async () => {
    const nextPath = path.join(directory, 'next.js');
    fs.writeFileSync(nextPath, CODE.repeat(10));
    fs.writeFileSync(path.join(directory, 'notes.md'), 'Not code. '.repeat(50));
    await atom.packages.activatePackage('language-javascript');
    await atom.packages.activatePackage('language-gfm');
    atom.project.setPaths([directory]);

    getButton('No photos').click();
    mashUntilFinished(await atom.workspace.open(filePath));
    press('x');
    await larpMode.openingPromise;
    expect(atom.workspace.getActiveTextEditor().getPath()).toBe(nextPath);
  });

  it('leaves shortcuts and other text fields alone', async () => {
    getButton('No photos').click();
    await atom.workspace.open(filePath);
    const input = document.createElement('input');
    atom.workspace.addModalPanel({ item: input });

    expect(press('x', input).defaultPrevented).toBe(false);
    press('p', undefined, { metaKey: true });
    expect(larpMode.session).toBe(null);
  });

  it('only uses the camera with permission, once the mashing starts', async () => {
    getButton('Use camera').click();
    expect(Camera.requestAccess).toHaveBeenCalled();
    await Camera.requestAccess();
    await atom.workspace.open(filePath);
    expect(Camera.prototype.start).not.toHaveBeenCalled();
    press('x');
    press('x');
    expect(Camera.prototype.start.callCount).toBe(1);
    press('Escape');
    expect(Camera.prototype.stop).toHaveBeenCalled();
  });

  it('never uses the camera without permission', async () => {
    getButton('No photos').click();
    await atom.workspace.open(filePath);
    press('x');
    expect(Camera.requestAccess).not.toHaveBeenCalled();
    expect(Camera.prototype.start).not.toHaveBeenCalled();
  });

  it('shows everything the user typed in a text box', async () => {
    getButton('No photos').click();
    await atom.workspace.open(filePath);
    const keys = [...'asdf'.repeat(500)];
    for (const key of keys) press(key);
    press('Escape');

    const textArea = document.querySelector('.larp-mode-report textarea');
    expect(textArea.value).toBe(keys.join(''));
    expect(textArea.readOnly).toBe(true);
    expect(textArea.scrollHeight).toBeGreaterThan(textArea.clientHeight);
    const film = document.querySelector('.larp-mode-report canvas');
    expect(film.getBoundingClientRect().right).toBeLessThan(
      textArea.getBoundingClientRect().left,
    );
  });

  it('exports the report as an image', async () => {
    getButton('No photos').click();
    await atom.workspace.open(filePath);
    press('x');
    press('Escape');
    expect(getButton('Destroy the evidence')).toBeTruthy();

    // Keys that come too late don't press buttons.
    expect(press('Enter').defaultPrevented).toBe(true);

    const imagePath = path.join(directory, 'report.png');
    spyOn(atom.applicationDelegate, 'showSaveDialog').andReturn(
      Promise.resolve({ filePath: imagePath }),
    );
    let exportPromise;
    const { exportReport } = larpMode;
    spyOn(larpMode, 'exportReport').andCallFake((canvas) => {
      exportPromise = exportReport.call(larpMode, canvas);
    });
    larpMode.coolDownEnd = 0;
    getButton('Export image').click();
    await exportPromise;
    expect(fs.readFileSync(imagePath).toString('latin1', 1, 4)).toBe('PNG');
  });

  describe('the report', () => {
    const measure = (text) => text.length;

    it('shows special keys and wraps lines', () => {
      expect(keysToText(['a', 'Backspace', 'Enter', 'F12'])).toBe('a⌫⏎\n[F12]');
      expect(layOutKeys(['a', 'Backspace', 'F5', 'b'], 4, 9, measure)).toEqual([
        'a⌫F5',
        'b',
      ]);
      expect(layOutKeys(['a', 'Enter', 'b'], 4, 9, measure)).toEqual([
        'a⏎',
        'b',
      ]);
    });

    it('says how many keys are left out of the image', () => {
      const keys = Array(1100).fill('a');
      expect(layOutKeys(keys, 5, 3, measure)).toEqual([
        'aaaaa',
        'aaaaa',
        '… and 1,090 more keys',
      ]);
      expect(layOutKeys(keys, 550, 2, measure).length).toBe(2);
    });

    it('sums up the session', () => {
      const session = { startTime: 0, endTime: 1000, characterCount: 1 };
      expect(
        summarize({ ...session, keys: ['a'], paths: new Set(['/a/b.js']) }),
      ).toEqual([
        'You hit 1 key in 1 second.',
        'That “wrote” 1 character of b.js. None of them were yours.',
      ]);
    });
  });
});
