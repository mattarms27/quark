const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { assert } = require('chai');
const { ipcMain } = require('electron');
const temp = require('temp').track();
const {
  findUpdate,
  getArchiveName,
} = require('../../src/main-process/updates/release');
const UpdateInstaller = require('../../src/main-process/updates/update-installer');
const UpdateManager = require('../../src/main-process/updates/update-manager');

const REPLACE_APP =
  require.resolve('../../src/main-process/updates/replace-app.js');
const asNode = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };

function buildRelease(version, { platform = 'darwin', arch = 'arm64' } = {}) {
  return {
    tag_name: `v${version}`,
    body: 'Notes',
    html_url: `https://example.com/v${version}`,
    assets: [
      {
        name: getArchiveName({ version, platform, arch }),
        state: 'uploaded',
        size: 10,
        digest: `sha256:${'a'.repeat(64)}`,
        browser_download_url: 'https://example.com/update.zip',
      },
    ],
  };
}

const respondWith =
  (body, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });

describe('updates', function () {
  this.timeout(60 * 1000);

  describe('findUpdate', () => {
    const find = (fetch, version = '2.0.0') =>
      findUpdate({
        url: 'https://example.com',
        version,
        platform: 'darwin',
        arch: 'arm64',
        fetch,
      });

    it('finds a newer version and its download for this computer', async () => {
      assert.deepEqual(await find(respondWith(buildRelease('2.10.0'))), {
        version: '2.10.0',
        notes: 'Notes',
        page: 'https://example.com/v2.10.0',
        download: {
          url: 'https://example.com/update.zip',
          size: 10,
          sha256: 'a'.repeat(64),
        },
      });
    });

    it('ignores the same version, older ones and unknown tags', async () => {
      const release = respondWith(buildRelease('2.1.0'));
      assert.isNull(await find(release, '2.1.0'));
      assert.isNull(await find(release, '2.2.0'));
      assert.isNull(await find(respondWith({ tag_name: 'nightly' })));
    });

    it('finds nothing if there are no releases', async () => {
      assert.isNull(await find(respondWith({}, 404)));
    });

    it('fails if GitHub has a problem', async () => {
      const error = await find(respondWith({}, 503)).catch((error) => error);
      assert.match(error.message, /503/);
    });

    it('has no download if that is for other computers or can’t be checked', async () => {
      const other = buildRelease('2.1.0', { arch: 'x64' });
      assert.isNull((await find(respondWith(other))).download);
      const unchecked = buildRelease('2.1.0');
      delete unchecked.assets[0].digest;
      assert.isNull((await find(respondWith(unchecked))).download);
    });
  });

  describe('replace-app', () => {
    let folder, source, target, resultPath;

    beforeEach(() => {
      folder = temp.mkdirSync('quark-replace-');
      source = path.join(folder, 'update', 'Quark.app');
      target = path.join(folder, 'Applications', 'Quark.app');
      resultPath = path.join(folder, 'result.json');
      for (const [app, version] of [
        [source, 'new'],
        [target, 'old'],
      ]) {
        fs.mkdirSync(app, { recursive: true });
        fs.writeFileSync(path.join(app, 'version'), version);
      }
    });

    const replace = (options) =>
      spawnSync(
        process.execPath,
        [
          REPLACE_APP,
          JSON.stringify({
            source,
            target,
            resultPath,
            version: '2.1.0',
            ...options,
          }),
        ],
        { env: asNode },
      );
    const getVersion = () =>
      fs.readFileSync(path.join(target, 'version'), 'utf8');
    const getResult = () => JSON.parse(fs.readFileSync(resultPath, 'utf8'));

    it('waits for the app to quit and leaves nothing else behind', () => {
      const app = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 700)'], {
        env: asNode,
      });
      const startedAt = Date.now();
      // The app remains as a zombie until this process notices that it is gone, so
      // let another process wait for it.
      const helper = spawn(
        process.execPath,
        [
          REPLACE_APP,
          JSON.stringify({
            pid: app.pid,
            source,
            target,
            resultPath,
            version: '2.1.0',
          }),
        ],
        { env: asNode },
      );
      return new Promise((resolve) => helper.on('exit', resolve)).then(() => {
        assert.isAtLeast(Date.now() - startedAt, 600);
        assert.equal(getVersion(), 'new');
        assert.deepEqual(getResult(), { version: '2.1.0' });
        assert.deepEqual(fs.readdirSync(path.dirname(target)), ['Quark.app']);
      });
    });

    it('keeps the old version if the new one is missing', () => {
      fs.rmSync(source, { recursive: true });
      replace({ pid: 2 ** 22 + 1 });
      assert.equal(getVersion(), 'old');
      assert.match(getResult().error, /ENOENT/);
      assert.deepEqual(fs.readdirSync(path.dirname(target)), ['Quark.app']);
    });

    if (process.platform !== 'win32') {
      it('keeps the old version if it isn’t allowed to replace it', () => {
        fs.chmodSync(path.dirname(target), 0o555);
        try {
          replace({ pid: 2 ** 22 + 1 });
          assert.equal(getVersion(), 'old');
          assert.match(getResult().error, /EACCES/);
        } finally {
          fs.chmodSync(path.dirname(target), 0o755);
        }
      });
    }
  });

  if (process.platform === 'darwin') {
    describe('UpdateInstaller', () => {
      let folder, target, installer, server, archive, url;

      // An app that answers like the real one, but is a lot smaller.
      function buildApp(app, version) {
        const executable = path.join(app, 'Contents', 'MacOS', 'Quark');
        const resources = path.join(app, 'Contents', 'Resources', 'app');
        fs.mkdirSync(path.dirname(executable), { recursive: true });
        fs.mkdirSync(resources, { recursive: true });
        fs.writeFileSync(
          executable,
          `#!/bin/sh\nexec "${process.execPath}" "$@"\n`,
          { mode: 0o755 },
        );
        fs.writeFileSync(
          path.join(resources, 'package.json'),
          JSON.stringify({ version }),
        );
        fs.writeFileSync(
          path.join(app, 'Contents', 'Info.plist'),
          `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Quark</string><key>CFBundleIdentifier</key><string>test.quark</string></dict></plist>`,
        );
        run('codesign', ['--force', '--sign', '-', app]);
      }

      function run(command, args) {
        const { status, stderr } = spawnSync(command, args);
        assert.equal(status, 0, String(stderr));
      }

      function pack(version, change = () => {}) {
        const app = path.join(temp.mkdirSync('quark-new-'), 'Quark.app');
        buildApp(app, version);
        change(app);
        const file = path.join(path.dirname(app), 'update.zip');
        run('ditto', ['-c', '-k', '--keepParent', app, file]);
        archive = fs.readFileSync(file);
      }

      const prepare = ({ version = '2.1.0', sha256, ...options } = {}) =>
        installer.prepare(
          {
            version,
            download: {
              url,
              size: archive.length,
              sha256:
                sha256 ||
                crypto.createHash('sha256').update(archive).digest('hex'),
            },
          },
          {
            signal: new AbortController().signal,
            onProgress: () => {},
            onDownloaded: () => {},
            ...options,
          },
        );
      const getError = (promise) =>
        promise.then(
          () => assert.fail('It worked.'),
          ({ message }) => message,
        );

      beforeEach(async () => {
        folder = temp.mkdirSync('quark-install-');
        target = path.join(folder, 'Quark.app');
        buildApp(target, '2.0.0');
        installer = new UpdateInstaller({
          target,
          executablePath: path.join(target, 'Contents', 'MacOS', 'Quark'),
          resourcesPath: path.join(target, 'Contents', 'Resources'),
          folder: path.join(folder, 'update'),
          isPackaged: true,
          fetch,
        });
        server = http.createServer((request, response) =>
          response.end(archive),
        );
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        url = `http://127.0.0.1:${server.address().port}`;
      });

      afterEach(() => {
        server.closeAllConnections();
        server.close();
      });

      it('gets a new version ready', async () => {
        pack('2.1.0');
        const progress = [];
        await prepare({ onProgress: (received) => progress.push(received) });
        assert.isTrue(fs.existsSync(installer.source));
        assert.isAbove(progress.length, 0);
        assert.deepEqual(fs.readdirSync(installer.folder), ['app']);
      });

      it('refuses a download with other contents', async () => {
        pack('2.1.0');
        assert.match(
          await getError(prepare({ sha256: 'b'.repeat(64) })),
          /damaged/,
        );
        assert.isFalse(fs.existsSync(installer.source));
      });

      it('refuses an app that was changed after it was signed', async () => {
        pack('2.1.0', (app) =>
          fs.writeFileSync(
            path.join(app, 'Contents', 'Resources', 'app', 'evil.js'),
            '',
          ),
        );
        assert.match(await getError(prepare()), /signature/);
      });

      it('refuses another version than the one that was announced', async () => {
        pack('1.0.0');
        assert.match(await getError(prepare()), /another version/);
      });

      it('refuses an app that doesn’t start', async () => {
        pack('2.1.0', (app) => {
          fs.writeFileSync(
            path.join(app, 'Contents', 'MacOS', 'Quark'),
            '#!/bin/sh\nexit 1\n',
          );
          run('codesign', ['--force', '--sign', '-', app]);
        });
        assert.match(await getError(prepare()), /doesn’t run/);
      });

      it('stops when it is cancelled', async () => {
        pack('2.1.0');
        const controller = new AbortController();
        const promise = getError(prepare({ signal: controller.signal }));
        controller.abort();
        assert.match(await promise, /abort/i);
      });

      it('knows when the app can’t be replaced', () => {
        assert.isNull(installer.getProblem());
        installer.target = '/Volumes/Quark/Quark.app';
        assert.match(installer.getProblem(), /Applications folder/);
        installer.target = '/System/Applications/Calculator.app';
        assert.match(installer.getProblem(), /isn’t allowed/);
        installer.isPackaged = false;
        assert.match(installer.getProblem(), /source code/);
      });

      it('returns the result of the last update once', async () => {
        fs.mkdirSync(installer.folder);
        fs.writeFileSync(installer.resultPath, '{"version":"2.1.0"}');
        assert.deepEqual(await installer.finishPrevious(), {
          version: '2.1.0',
        });
        assert.isFalse(fs.existsSync(installer.folder));
        assert.isNull(await installer.finishPrevious());
      });
    });
  }

  describe('UpdateManager', () => {
    let manager, release, stored, installer, window, isQuitting;

    class FakeWebContents extends EventEmitter {
      constructor() {
        super();
        this.messages = [];
      }
      send(...message) {
        this.messages.push(message);
      }
      // The names of all messages but the state since the last time.
      take() {
        return this.messages
          .splice(0)
          .map(([channel]) => channel)
          .filter((channel) => channel !== 'updates:state');
      }
    }
    const act = (action, sender = window) =>
      ipcMain.emit('updates:action', { sender }, action);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

    beforeEach(() => {
      release = buildRelease('2.1.0');
      stored = null;
      isQuitting = true;
      installer = {
        isPackaged: true,
        installed: [],
        finishPrevious: async () => null,
        getProblem: () => null,
        prepare: async () => {},
        install(options) {
          this.installed.push(options);
        },
      };
      window = new FakeWebContents();
      manager = new UpdateManager({
        version: '2.0.0',
        url: 'https://example.com',
        fetch: (url, options) =>
          release instanceof Error
            ? Promise.reject(release)
            : respondWith(release)(),
        storageFolder: {
          load: async () => stored,
          store: async (name, value) => {
            stored = value;
          },
        },
        installer,
        getActiveWebContents: () => window,
        quit: async () => isQuitting,
        platform: 'darwin',
        arch: 'arm64',
      });
    });

    afterEach(() => manager.dispose());

    const connect = (webContents = window) =>
      ipcMain.emit('updates:connect', { sender: webContents });

    it('shows an update in the first window that is ready', async () => {
      await manager.start();
      assert.equal(manager.state.status, 'available');
      const other = new FakeWebContents();
      connect();
      connect(other);
      assert.deepEqual(window.take(), ['updates:show']);
      assert.deepEqual(other.take(), []);
    });

    it('stays silent if there is nothing new or the check fails', async () => {
      connect();
      release = buildRelease('2.0.0');
      await manager.start();
      release = new Error('offline');
      await manager.start();
      assert.equal(manager.state.status, 'idle');
      assert.deepEqual(window.take(), []);
    });

    it('doesn’t check at all when the app runs from its source code', async () => {
      installer.isPackaged = false;
      await manager.start();
      assert.equal(manager.state.status, 'idle');
    });

    it('doesn’t mention a skipped version again, but does the one after it', async () => {
      connect();
      await manager.start();
      act('skip');
      await settle();
      assert.deepEqual(stored, { skippedVersion: '2.1.0' });
      window.take();

      await manager.start();
      assert.deepEqual(window.take(), []);
      release = buildRelease('2.2.0');
      await manager.start();
      assert.deepEqual(window.take(), ['updates:show']);
    });

    it('shows a skipped version to someone who asks for updates', async () => {
      connect();
      stored = { skippedVersion: '2.1.0' };
      await manager.check({ isManual: true });
      assert.equal(manager.state.status, 'available');
    });

    it('tells someone who asks that there is nothing new or that it failed', async () => {
      connect();
      release = buildRelease('2.0.0');
      await manager.check({ isManual: true });
      assert.equal(manager.state.status, 'current');
      release = new Error('offline');
      await manager.check({ isManual: true });
      assert.equal(manager.state.status, 'failed');
      assert.deepEqual(manager.state.error, {
        action: 'check',
        message: 'offline',
      });
      release = new Error('net::ERR_INTERNET_DISCONNECTED');
      await manager.check({ isManual: true });
      assert.match(manager.state.error.message, /internet connection/);
    });

    it('installs the update when the app quits, and only opens it again if asked to', async () => {
      connect();
      await manager.start();
      manager.willQuit('reopen');
      assert.deepEqual(installer.installed, []);

      act('show');
      act('download');
      await settle();
      assert.equal(manager.state.status, 'ready');
      manager.willQuit('reopen');
      act('restart');
      manager.willQuit('reopen');
      assert.deepEqual(installer.installed, [
        { reopen: undefined },
        { reopen: 'reopen' },
      ]);
    });

    it('doesn’t open the app again if the user first cancelled quitting', async () => {
      connect();
      await manager.start();
      act('download');
      await settle();
      isQuitting = false;
      act('restart');
      await settle();
      manager.willQuit('reopen');
      assert.deepEqual(installer.installed, [{ reopen: undefined }]);
    });

    it('only notifies someone who has closed the screen', async () => {
      connect();
      await manager.start();
      window.take();
      act('show');
      act('download');
      act('hide');
      await settle();
      assert.deepEqual(window.take(), ['updates:notify']);
    });

    it('can cancel a download and start it again', async () => {
      connect();
      await manager.start();
      act('show');
      installer.prepare = (update, { signal }) =>
        new Promise((resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        );
      act('download');
      assert.equal(manager.state.status, 'downloading');
      act('cancel');
      await settle();
      assert.equal(manager.state.status, 'available');

      installer.prepare = async () => {
        throw new Error('damaged');
      };
      act('download');
      await settle();
      assert.equal(manager.state.status, 'failed');
      installer.prepare = async () => {};
      act('download');
      await settle();
      assert.equal(manager.state.status, 'ready');
    });

    it('doesn’t download an update that can’t be installed', async () => {
      connect();
      installer.getProblem = () => 'Move it first.';
      await manager.start();
      assert.equal(manager.state.problem, 'Move it first.');
      act('download');
      assert.equal(manager.state.status, 'available');
    });

    it('reports the result of the last update', async () => {
      installer.finishPrevious = async () => ({ version: '2.0.0' });
      release = buildRelease('2.0.0');
      await manager.start();
      connect();
      assert.deepEqual(window.take(), ['updates:result']);
    });
  });
});
