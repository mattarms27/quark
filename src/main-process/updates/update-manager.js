const { ipcMain, shell } = require('electron');
const { CompositeDisposable } = require('event-kit');
const ipcHelpers = require('../../ipc-helpers');
const { findUpdate } = require('./release');

const STATE_FILE = 'updates.json';
const CHECK_TIMEOUT = 20 * 1000;

// Looks for a new version, and has the `updates` package tell the user about it.
//
// The `status` is one of these:
//
// * `idle` Nothing is known.
// * `checking`, `current` Only when the user has asked to check for updates.
// * `available` There is an `update`. If there is a `problem`, it can't be installed.
// * `downloading`, `preparing` The user has accepted it.
// * `ready` It will be installed when the app quits.
// * `failed` There is an `error`.
module.exports = class UpdateManager {
  constructor({
    version,
    url,
    fetch,
    storageFolder,
    installer,
    getActiveWebContents,
    quit,
    platform = process.platform,
    arch = process.arch,
  }) {
    Object.assign(this, {
      version,
      url,
      fetch,
      storageFolder,
      installer,
      getActiveWebContents,
      quit,
      platform,
      arch,
    });
    this.state = { status: 'idle', version };
    this.windows = new Set();
    // The window that shows the update, if any.
    this.viewer = null;
    this.undelivered = [];

    const actions = {
      show: (sender) => {
        this.viewer = sender;
      },
      hide: (sender) => {
        if (this.viewer === sender) this.viewer = null;
      },
      check: () => this.check({ isManual: true }),
      skip: () => this.skip(),
      download: () => this.download(),
      cancel: () => this.abortController && this.abortController.abort(),
      restart: () => this.restart(),
      'open-page': () => this.openPage(),
    };
    this.disposable = new CompositeDisposable(
      ipcHelpers.on(ipcMain, 'updates:connect', ({ sender }) =>
        this.connect(sender),
      ),
      ipcHelpers.on(ipcMain, 'updates:action', ({ sender }, name) =>
        actions[name](sender),
      ),
    );
  }

  dispose() {
    this.disposable.dispose();
  }

  // Called once each time the app starts.
  async start() {
    if (!this.installer.isPackaged) return;
    const result = await this.installer.finishPrevious();
    if (result) this.deliver('updates:result', result);
    await this.check();
  }

  // Windows ask for the state when they have loaded, also after a reload.
  connect(webContents) {
    if (!this.windows.has(webContents)) {
      this.windows.add(webContents);
      webContents.once('destroyed', () => this.disconnect(webContents));
    }
    if (this.viewer === webContents) this.viewer = null;
    webContents.send('updates:state', this.state);
    for (const message of this.undelivered.splice(0)) {
      webContents.send(...message);
    }
  }

  disconnect(webContents) {
    this.windows.delete(webContents);
    if (this.viewer === webContents) this.viewer = null;
  }

  // Send a message to a single window, or to the first one that opens.
  deliver(...message) {
    const active = this.getActiveWebContents();
    const [first] = this.windows;
    const webContents = this.windows.has(active) ? active : first;
    if (webContents) {
      webContents.send(...message);
    } else {
      this.undelivered.push(message);
    }
  }

  setState(state) {
    this.state = { version: this.version, ...state };
    for (const webContents of this.windows) {
      webContents.send('updates:state', this.state);
    }
  }

  // Only the user's own check says that there is nothing new or that it failed.
  async check({ isManual = false } = {}) {
    if (isManual) {
      this.isManualCheck = true;
      this.deliver('updates:show');
    }
    if (
      ['checking', 'downloading', 'preparing', 'ready'].includes(
        this.state.status,
      )
    ) {
      return;
    }
    // Another window may show what an earlier check has found.
    if (isManual) this.setState({ status: 'checking' });
    if (!this.checkPromise) {
      this.checkPromise = this.findUpdate().finally(() => {
        this.checkPromise = null;
        this.isManualCheck = false;
      });
    }
    await this.checkPromise;
  }

  async findUpdate() {
    let update;
    try {
      update = await findUpdate({
        url: this.url,
        version: this.version,
        platform: this.platform,
        arch: this.arch,
        fetch: this.fetch,
        signal: AbortSignal.timeout(CHECK_TIMEOUT),
      });
    } catch (error) {
      if (this.isManualCheck) this.fail('check', error);
      return;
    }

    if (!this.isManualCheck) {
      const { skippedVersion } =
        (await this.storageFolder.load(STATE_FILE)) || {};
      if (!update || !update.download || update.version === skippedVersion) {
        return;
      }
    }
    if (!update) {
      this.setState({ status: 'current' });
      return;
    }
    this.setState({
      status: 'available',
      update,
      problem: update.download
        ? this.installer.getProblem()
        : 'There is no download for this computer yet.',
    });
    if (!this.viewer) this.deliver('updates:show');
  }

  async skip() {
    const { status, update } = this.state;
    if (status !== 'available') return;
    this.setState({ status: 'idle' });
    await this.storageFolder.store(STATE_FILE, {
      skippedVersion: update.version,
    });
  }

  async download() {
    const { update, problem } = this.state;
    if (!update || problem || this.abortController) return;

    const { signal } = (this.abortController = new AbortController());
    const setProgress = (received) =>
      this.setState({ status: 'downloading', update, received });
    setProgress(0);
    try {
      await this.installer.prepare(update, {
        signal,
        onProgress: setProgress,
        onDownloaded: () => this.setState({ status: 'preparing', update }),
      });
      this.setState({ status: 'ready', update });
    } catch (error) {
      if (signal.aborted) {
        this.setState({ status: 'available', update, problem: null });
        return;
      }
      this.fail('download', error, update);
    } finally {
      this.abortController = null;
    }
    // The user has gone on with something else.
    if (!this.viewer) this.deliver('updates:notify');
  }

  fail(action, error, update) {
    // Chromium only has a code for these, such as `net::ERR_NAME_NOT_RESOLVED`.
    const isOffline =
      error.name === 'TimeoutError' || /^net::/.test(error.message);
    const message = isOffline
      ? 'GitHub can’t be reached, or the connection was lost. Check your internet connection.'
      : error.message;
    this.setState({ status: 'failed', error: { action, message }, update });
  }

  // The user can still keep the app open, to save a file for example.
  async restart() {
    if (this.state.status !== 'ready') return;
    this.isRestarting = true;
    this.isRestarting = await this.quit();
  }

  willQuit(reopen) {
    if (this.state.status !== 'ready') return;
    this.installer.install({ reopen: this.isRestarting ? reopen : undefined });
  }

  openPage() {
    const { update } = this.state;
    if (update && /^https:\/\//.test(update.page)) {
      shell.openExternal(update.page);
    }
  }
};
