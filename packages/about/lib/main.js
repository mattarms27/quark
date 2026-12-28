const { CompositeDisposable } = require('atom');

let AboutView = null;

const AboutURI = 'atom://about';

module.exports = {
  activate() {
    this.subscriptions = new CompositeDisposable(
      atom.workspace.addOpener((uri) => {
        if (uri === AboutURI) return this.deserializeAboutView();
      }),
    );
  },

  deactivate() {
    this.subscriptions.dispose();
    if (this.aboutView) this.aboutView.destroy();
    this.aboutView = null;
  },

  deserializeAboutView() {
    if (!this.aboutView) {
      if (!AboutView) AboutView = require('./components/about-view');
      this.aboutView = new AboutView({
        uri: AboutURI,
        currentAtomVersion: atom.getVersion(),
        currentElectronVersion: process.versions.electron,
        currentChromeVersion: process.versions.chrome,
        currentNodeVersion: process.version,
      });
    }
    return this.aboutView;
  },
};
