const fs = require('fs-plus');
const path = require('path');
const temp = require('temp').track();
const { assert } = require('chai');
const ConfigFile = require('../../src/config-file');
const { stopAllWatchers } = require('../../src/path-watcher');

// `spec/config-file-spec.js` tests the rest, but in a window. The main process is
// where the settings are watched, and it doesn't have the globals of windows.
describe('ConfigFile in the main process', function () {
  this.timeout(10 * 1000);

  let filePath, configFile, errors, subscription;

  beforeEach(async () => {
    filePath = path.join(
      fs.realpathSync(temp.mkdirSync('config-file')),
      'config.cson',
    );
    fs.writeFileSync(filePath, "'*': editor: softWrap: false\n");
    configFile = new ConfigFile(filePath);
    errors = [];
    configFile.onDidError((message) => errors.push(message));
    subscription = await configFile.watch();
  });

  afterEach(async () => {
    subscription.dispose();
    await stopAllWatchers();
  });

  it('has the new settings after they were saved', async () => {
    assert.deepEqual(errors, []);
    await configFile.update({ '*': { editor: { softWrap: true } } });
    assert.isTrue(configFile.get()['*'].editor.softWrap);
  });

  it('notices when the file is edited', async () => {
    const change = new Promise((resolve) => configFile.onDidChange(resolve));
    fs.writeFileSync(filePath, "'*': editor: fontSize: 20\n");
    assert.deepEqual(await change, { '*': { editor: { fontSize: 20 } } });
    assert.deepEqual(errors, []);
  });
});
