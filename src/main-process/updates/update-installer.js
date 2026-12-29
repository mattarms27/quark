const { execFile, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { getAppFolderName } = require('./release');

const execute = promisify(execFile);

async function run(command, args, { problem, ...options } = {}) {
  try {
    return await execute(command, args, options);
  } catch (error) {
    throw new Error(problem, { cause: error });
  }
}

const STALL_TIMEOUT = 60 * 1000;
const START_TIMEOUT = 60 * 1000;
const PROGRESS_INTERVAL = 100;

// Gets an update ready while the app is running, and puts it in place afterwards.
module.exports = class UpdateInstaller {
  // * `target` The app to replace: the bundle on macOS, otherwise its folder.
  // * `executablePath` and `resourcesPath` Where those are in the target.
  // * `folder` Where to keep the update until it is installed.
  constructor({
    target,
    executablePath,
    resourcesPath,
    folder,
    isPackaged,
    fetch,
    platform = process.platform,
    arch = process.arch,
  }) {
    this.target = target;
    this.executable = path.relative(target, executablePath);
    this.resources = path.relative(target, resourcesPath);
    this.folder = folder;
    this.isPackaged = isPackaged;
    this.fetch = fetch;
    this.platform = platform;
    this.arch = arch;

    this.source = path.join(
      folder,
      'app',
      getAppFolderName({ platform, arch }),
    );
    this.resultPath = path.join(folder, 'result.json');
  }

  // Returns why the app can't be replaced, or null.
  getProblem() {
    if (!this.isPackaged) {
      return 'This copy of Quark runs from its source code. Use Git to update it.';
    }
    // macOS runs a downloaded app from a read-only copy until it has been moved.
    if (/^\/Volumes\/|\/AppTranslocation\//.test(this.target)) {
      return 'Quark can only update itself after you have moved it to your Applications folder. Quit it, move it there, and open it again.';
    }
    try {
      fs.accessSync(this.target, fs.constants.W_OK);
      fs.accessSync(path.dirname(this.target), fs.constants.W_OK);
    } catch (error) {
      return `Quark isn’t allowed to replace itself in ${path.dirname(this.target)}. Install the update yourself, or ask whoever manages this computer.`;
    }
    return null;
  }

  // Returns the `version` of an update that has been installed since the last time,
  // with an `error` if that failed. Removes what is left of it.
  async finishPrevious() {
    let result = null;
    try {
      result = JSON.parse(await fs.promises.readFile(this.resultPath, 'utf8'));
    } catch (error) {
      // There was no update.
    }
    await this.clean().catch(() => {});
    return result;
  }

  clean() {
    return fs.promises.rm(this.folder, {
      recursive: true,
      force: true,
      maxRetries: 3,
    });
  }

  async prepare({ version, download }, { signal, onProgress, onDownloaded }) {
    await this.clean();
    await fs.promises.mkdir(path.dirname(this.source), { recursive: true });
    const archive = path.join(this.folder, 'update.zip');
    await this.download(download, archive, { signal, onProgress });
    onDownloaded();
    await this.extract(archive, path.dirname(this.source));
    await fs.promises.rm(archive);
    await this.verify(version);
    this.version = version;
  }

  async download({ url, size, sha256 }, file, { signal, onProgress }) {
    const stalled = new AbortController();
    let timer;
    const expectData = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => stalled.abort(new Error('The connection was lost.')),
        STALL_TIMEOUT,
      );
    };
    expectData();

    const hash = crypto.createHash('sha256');
    const output = await fs.promises.open(file, 'w');
    let received = 0;
    let reportedAt = 0;
    try {
      const response = await this.fetch(url, {
        signal: AbortSignal.any([signal, stalled.signal]),
      });
      if (!response.ok) {
        throw new Error(`GitHub answered with the status ${response.status}.`);
      }
      for await (const chunk of response.body) {
        expectData();
        hash.update(chunk);
        await output.writeFile(chunk);
        received += chunk.length;
        if (Date.now() - reportedAt >= PROGRESS_INTERVAL) {
          reportedAt = Date.now();
          onProgress(received);
        }
      }
    } finally {
      clearTimeout(timer);
      await output.close();
    }
    if (received !== size || hash.digest('hex') !== sha256) {
      throw new Error('The download is damaged.');
    }
  }

  async extract(archive, folder) {
    const problem = 'The download could not be unpacked. Is the disk full?';
    if (this.platform === 'darwin') {
      await run('/usr/bin/ditto', ['-x', '-k', archive, folder], { problem });
    } else {
      // Part of Windows. One from Git, which can't read archives like this, may
      // come first in the path.
      const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
      await run(tar, ['-xf', archive, '-C', folder], { problem });
    }
  }

  // Make sure that the app will start before the one that does is given up.
  async verify(version) {
    if (this.platform === 'darwin') await this.verifySignature();

    const metadata = path.join(
      this.source,
      this.resources,
      'app',
      'package.json',
    );
    const { stdout } = await run(
      path.join(this.source, this.executable),
      [
        '-p',
        `JSON.stringify([require(${JSON.stringify(metadata)}).version, process.arch])`,
      ],
      {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        timeout: START_TIMEOUT,
        problem: 'The new version doesn’t run on this computer.',
      },
    );
    const [actualVersion, actualArch] = JSON.parse(stdout);
    if (actualVersion !== version || actualArch !== this.arch) {
      throw new Error('The download contains another version of Quark.');
    }
  }

  async verifySignature() {
    const codesign = (...args) =>
      run('/usr/bin/codesign', args, {
        problem: 'The download doesn’t have the right signature.',
      });
    await codesign('--verify', '--deep', '--strict', this.source);

    // Builds with a certificate are only replaced by ones from the same developer.
    const { stderr } = await codesign('-d', '--verbose=2', this.target);
    const [, team] = /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(stderr) || [];
    if (team) {
      await codesign(
        '--verify',
        `-R=anchor apple generic and certificate leaf[subject.OU] = "${team}"`,
        this.source,
      );
    }
  }

  // Start what replaces the app when this process has ended.
  //
  // * `reopen` (optional) The `args` and `env` to start the app with afterwards.
  install({ reopen } = {}) {
    const script = path.join(this.folder, 'replace-app.js');
    fs.copyFileSync(path.join(__dirname, 'replace-app.js'), script);
    const options = {
      pid: process.pid,
      source: this.source,
      target: this.target,
      version: this.version,
      resultPath: this.resultPath,
      reopen: reopen && {
        ...reopen,
        target: this.target,
        executable: this.executable,
      },
    };
    spawn(
      path.join(this.source, this.executable),
      [script, JSON.stringify(options)],
      {
        cwd: os.tmpdir(),
        detached: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: 'ignore',
      },
    ).unref();
  }
};
