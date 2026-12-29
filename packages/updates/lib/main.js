const { ipcRenderer } = require('electron');
const { CompositeDisposable, Disposable } = require('atom');
const UpdatePanel = require('./update-panel');

module.exports = {
  activate() {
    this.state = null;
    this.panel = null;
    this.subscriptions = new CompositeDisposable();
    this.listen('updates:state', (state) => {
      this.state = state;
      if (this.panel) this.panel.update(state);
    });
    this.listen('updates:show', () => this.show());
    this.listen('updates:notify', () => this.notify());
    this.listen('updates:result', (result) => this.showResult(result));
    ipcRenderer.send('updates:connect');
  },

  deactivate() {
    this.subscriptions.dispose();
    this.hide();
  },

  listen(channel, callback) {
    const listener = (event, ...args) => callback(...args);
    ipcRenderer.on(channel, listener);
    this.subscriptions.add(
      new Disposable(() => ipcRenderer.removeListener(channel, listener)),
    );
  },

  run(action) {
    ipcRenderer.send('updates:action', action);
  },

  show() {
    this.run('show');
    if (this.panel) return;
    this.panel = new UpdatePanel({
      state: this.state,
      run: (action) => this.run(action),
      onClose: () => this.hide(),
    });
  },

  hide() {
    if (!this.panel) return;
    this.panel.destroy();
    this.panel = null;
    this.run('hide');
  },

  // Something has happened after the panel was closed. Don't get in the way.
  notify() {
    const { status, update, error } = this.state;
    if (status === 'ready') {
      const notification = atom.notifications.addInfo(
        `Quark ${update.version} is ready`,
        {
          description: 'It will be installed when you quit Quark.',
          dismissable: true,
          buttons: [
            {
              text: 'Restart and update',
              onDidClick: () => {
                notification.dismiss();
                this.run('restart');
              },
            },
          ],
        },
      );
    } else if (status === 'failed') {
      const notification = atom.notifications.addWarning(
        `Quark ${update.version} couldn’t be downloaded`,
        {
          description: error.message,
          dismissable: true,
          buttons: [
            {
              text: 'Try again',
              onDidClick: () => {
                notification.dismiss();
                this.run('download');
                this.show();
              },
            },
          ],
        },
      );
    }
  },

  showResult({ version, error }) {
    if (error) {
      atom.notifications.addError(`Quark ${version} couldn’t be installed`, {
        description: 'You still have the version from before.',
        detail: error,
        dismissable: true,
      });
    } else {
      atom.notifications.addSuccess(`Quark was updated to ${version}`);
    }
  },
};
